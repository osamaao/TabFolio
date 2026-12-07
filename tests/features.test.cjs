const assert = require('node:assert/strict');
const {test} = require('node:test');
const TF = require('../core.js');
const {browser, START} = require('./browser.cjs');

async function newTab(b,url,options={}) { const tab=await b.chrome.tabs.create({url,active:false,...options}); await b.drain(); return b.tabs.get(tab.id); }
function sample(overrides={}) { return {version:2,id:'sample',timestamp:START,name:'Research',windows:[{focused:true,groups:[{key:'g',title:'Work',color:'blue',collapsed:false}],tabs:[{url:'https://example.com/',title:'Example',groupKey:'g',pinned:false,active:true}]}],...overrides}; }

test('editing an automatically grouped tab follows the URL from onUpdated',async()=>{
  const b=browser();await b.drain();
  const tab=await newTab(b,'https://first.example.com/');
  const sourceGroup=tab.groupId;
  const destination=await newTab(b,'https://second.example.org/');
  // Chrome can expose the previous page through pendingUrl while reporting the
  // newly edited address in change.url. The event URL is the authoritative one.
  b.tabs.get(tab.id).pendingUrl=tab.url;
  await b.chrome.tabs.update(tab.id,{url:'https://second.example.org/new'});await b.drain();
  assert.equal(b.tabs.get(tab.id).groupId,destination.groupId);
  assert.notEqual(b.tabs.get(tab.id).groupId,sourceGroup);
  assert.deepEqual(b.errors,[]);
});
test('completion retries routing with the committed URL after an edited address',async()=>{
  const b=browser();await b.drain();
  const tab=await newTab(b,'https://first.example.com/');
  const sourceGroup=tab.groupId;
  const destination=await newTab(b,'https://second.example.org/');
  const live=b.tabs.get(tab.id);
  live.url='https://second.example.org/committed';
  delete live.pendingUrl;
  b.chrome.tabs.onUpdated.emit(tab.id,{status:'complete'},structuredClone(live));
  await b.drain();
  assert.equal(b.tabs.get(tab.id).groupId,destination.groupId);
  assert.notEqual(b.tabs.get(tab.id).groupId,sourceGroup);
  assert.deepEqual(b.errors,[]);
});
test('URL updates with group metadata still follow automatic routing',async()=>{
  const b=browser();await b.drain();
  const tab=await newTab(b,'https://first.example.com/');
  const sourceGroup=tab.groupId;
  const destination=await newTab(b,'https://second.example.org/');
  const live=b.tabs.get(tab.id);
  live.url='https://second.example.org/combined-update';
  b.chrome.tabs.onUpdated.emit(tab.id,{url:live.url,groupId:sourceGroup},structuredClone(live));
  await b.drain();
  assert.equal(b.tabs.get(tab.id).groupId,destination.groupId);
  assert.deepEqual(b.errors,[]);
});
test('Keep expanded persists through a worker and browser restart',async()=>{
  const b=browser(); await b.drain(); await b.request('keepExpanded',{groupId:20,keepExpanded:true});
  await b.restartWorker(); b.at(50); await b.scan(); assert.equal(b.isCollapsed(20),false);
  await b.restartBrowser(); b.at(100); await b.scan(); assert.equal(b.isCollapsed(20),false);
});
test('timed pause suppresses grouping and collapse and expires',async()=>{
  const b=browser(); await b.drain(); await b.scan(); await b.request('pause',{minutes:15});
  const tab=await newTab(b,'https://example.com'); assert.equal(tab.groupId,-1);
  b.at(14); await b.scan(); assert.equal(b.isCollapsed(20),false);
  b.at(16); await b.scan(); assert.equal(b.isCollapsed(20),true);
  await b.group(tab.id); assert.ok(b.tabs.get(tab.id).groupId>=0);
});
test('duplicate matching preserves query parameters, their order, routes and protocols',()=>{
  for(const [a,b] of [
    ['https://x.com/?s=a','https://x.com/?s=b'],['https://x.com/#/inbox','https://x.com/#/settings'],
    ['http://x.com/','https://x.com/'],['https://x.com/?a=1&b=2','https://x.com/?b=2&a=1'],
    ['https://x.com/?utm_source=a','https://x.com/?utm_source=b']]) assert.notEqual(TF.duplicateKey(a),TF.duplicateKey(b));
  assert.equal(TF.duplicateKey('HTTPS://EXAMPLE.COM:443/'),TF.duplicateKey('https://example.com/'));
});
test('duplicate close requires a retained copy and protects active tabs',async()=>{
  const b=browser({autoGroup:false}); await b.drain(); const a=await newTab(b,'https://same.com/'), c=await newTab(b,'https://same.com/');
  await assert.rejects(b.request('closeDuplicates',{selection:[{id:a.id,url:a.url},{id:c.id,url:c.url}]}),/Keep at least/);
  await b.activate(a.id); await assert.rejects(b.request('closeDuplicates',{selection:[{id:a.id,url:a.url}]}),/protected/);
  const result=await b.request('closeDuplicates',{selection:[{id:c.id,url:c.url}]}); assert.equal(result.closed,1); assert.ok(b.tabs.has(a.id)); assert.ok(!b.tabs.has(c.id));
});
test('duplicate close revalidates a selected URL after navigation',async()=>{
  const b=browser({autoGroup:false}); await b.drain(); const a=await newTab(b,'https://same.com/'); await newTab(b,'https://same.com/');
  b.tabs.get(a.id).url='https://different.com/';
  await assert.rejects(b.request('closeDuplicates',{selection:[{id:a.id,url:'https://same.com/'}]}),/changed/); assert.ok(b.tabs.has(a.id));
});

test('duplicate close does not remove a tab that becomes private during revalidation',async()=>{
  const b=browser({autoGroup:false}); await b.drain(); const a=await newTab(b,'https://same.com/'); await newTab(b,'https://same.com/');
  const get=b.chrome.tabs.get; let changed=false;
  b.chrome.tabs.get=async id=>{
    const tab=await get(id);
    if (!changed && id===a.id) { changed=true; b.tabs.get(id).incognito=true; tab.incognito=true; }
    return tab;
  };
  const result=await b.request('closeDuplicates',{selection:[{id:a.id,url:a.url}]});
  assert.equal(result.closed,0); assert.ok(b.tabs.has(a.id));
});
test('manual snapshots work with automatic capture off and include ungrouped and pinned tabs',async()=>{
  const b=browser({snapshotsEnabled:false}); await b.drain(); await newTab(b,'https://pinned.com/',{pinned:true});
  await b.request('captureNow'); const saved=b.local.snapshots[0]; assert.equal(saved.windows[0].tabs.length,4);
  assert.ok(saved.windows[0].tabs.some(t=>t.pinned)); assert.ok(saved.windows[0].tabs.some(t=>t.groupKey===null));
  await b.worker.exclusive(()=>b.worker.captureSnapshot({automatic:true})); assert.equal(b.local.snapshots.length,1);
});
test('capture/restore preserves multi-window groups, order, pins and active tabs',async()=>{
  const b=browser({autoGroup:false}); await b.drain();
  await b.chrome.tabs.update(3,{url:'https://ungrouped.com/'}); await newTab(b,'https://pinned.com/',{pinned:true});
  const win=await b.chrome.windows.create({url:'https://windowtwo.com/',focused:false}); await b.drain();
  await b.request('captureNow'); const snapshot=b.local.snapshots[0];
  const restored=await b.request('restoreSnapshot',{snapshotId:snapshot.id}); assert.equal(restored.partial,false); assert.equal(restored.windowIds.length,2);
  for(const [i,id] of restored.windowIds.entries()) {
    const live=[...b.tabs.values()].filter(t=>t.windowId===id).sort((a,c)=>a.index-c.index);
    const saved=snapshot.windows[i];
    assert.deepEqual(live.map(t=>t.url),saved.tabs.map(t=>t.url)); assert.deepEqual(live.map(t=>t.pinned),saved.tabs.map(t=>t.pinned));
    assert.deepEqual(live.map(t=>t.active),saved.tabs.map(t=>t.active));
    assert.deepEqual(live.map(t=>t.groupId<0?null:b.groups.get(t.groupId).title),saved.tabs.map(t=>saved.groups.find(g=>g.key===t.groupKey)?.title??null));
    for(const tab of live) { await b.chrome.tabs.update(tab.id,{url:tab.url+'?next=1'}); } await b.drain();
    assert.deepEqual(live.map(t=>t.groupId<0?null:b.groups.get(t.groupId).title),saved.tabs.map(t=>saved.groups.find(g=>g.key===t.groupKey)?.title??null));
  }
  assert.ok(b.windows.has(win.id)); assert.ok(b.windows.has(1));
});
test('restoring a selected group opens only its members',async()=>{
  const b=browser(); await b.drain(); b.local.snapshots=[sample()];
  const result=await b.request('restoreSnapshot',{snapshotId:'sample',selection:{windowIndex:0,groupKey:'g'}});
  assert.equal(result.restored,1); assert.equal(result.windowIds.length,1);
});
test('unsupported URLs and individual restore failures are reported as partial',async()=>{
  const b=browser(); await b.drain(); const saved=sample();
  saved.windows[0].tabs.push({url:'chrome://settings/',groupKey:null},{url:'https://fail.test/',groupKey:null}); b.local.snapshots=[saved];
  const result=await b.request('restoreSnapshot',{snapshotId:'sample'});
  assert.equal(result.restored,1); assert.equal(result.skipped,1); assert.equal(result.failures.length,1); assert.equal(result.partial,true);
  assert.equal(b.session.restoreInProgress,false);
});
test('legacy snapshots migrate without merging their windows',()=>{
  const legacy={id:123,timestamp:START,name:'Old snapshot',groups:[{windowId:1,title:'One',color:'blue',tabs:[{url:'https://one.com'}]},{windowId:2,title:'Two',color:'red',tabs:[{url:'https://two.com'}]}]};
  const converted=TF.normalizeSnapshot(legacy); assert.equal(converted.version,2); assert.equal(converted.id,'123'); assert.equal(converted.windows.length,2);
  assert.equal(converted.windows[1].tabs[0].groupKey,converted.windows[1].groups[0].key);
});
test('invalid import changes nothing, and import never evicts existing snapshots',async()=>{
  const b=browser({snapshotMax:1}); await b.drain(); b.local.snapshots=[sample()];
  const invalid=sample({id:'invalid'}); invalid.windows[0].tabs[0].groupKey='missing';
  await assert.rejects(b.request('importSnapshots',{data:{snapshots:[invalid]}}),/missing group/); assert.equal(b.local.snapshots[0].id,'sample');
  await assert.rejects(b.request('importSnapshots',{data:{snapshots:[sample({id:'another'})]}}),/snapshot limit/); assert.equal(b.local.snapshots.length,1);
});
test('export format round trips and hostile names stay as plain data',()=>{
  const saved=sample({name:'<img src=x onerror=alert(1)>'});
  assert.deepEqual(TF.parseImport({format:'tabfolio',version:2,snapshots:[saved]}),[TF.normalizeSnapshot(saved)]);
  assert.throws(()=>TF.parseImport({format:'tabfolio',version:99,snapshots:[saved]}),/Unsupported/);
  assert.throws(()=>TF.normalizeSnapshot(sample({version:99})),/Unsupported/);
});
test('concurrent capture and deletion retain the newly captured snapshot',async()=>{
  const b=browser(); await b.drain(); b.local.snapshots=[sample()];
  await Promise.all([b.request('captureNow'),b.request('deleteSnapshot',{snapshotId:'sample'})]);
  assert.equal(b.local.snapshots.length,1); assert.notEqual(b.local.snapshots[0].id,'sample');
});
test('storage quota failure preserves the existing snapshots',async()=>{
  const b=browser(); await b.drain(); b.local.snapshots=[sample()];
  b.chrome.storage.local.getBytesInUse=async key=>key===null?10*1024*1024:100;
  await assert.rejects(b.request('captureNow'),/Not enough/); assert.equal(b.local.snapshots.length,1); assert.equal(b.local.snapshots[0].id,'sample');
});
test('normal operations do not log background errors',async()=>{
  const b=browser(); await b.drain(); await newTab(b,'https://example.com'); await b.request('captureNow'); await b.scan(); await b.drain(); assert.deepEqual(b.errors,[]);
});

test('snapshot grouping failures keep tabs and report incomplete layout',async()=>{
  const b=browser(); await b.drain(); b.local.snapshots=[sample()];
  b.chrome.tabs.group=async()=>{throw Error('Grouping is temporarily unavailable');};
  const result=await b.request('restoreSnapshot',{snapshotId:'sample'});
  assert.equal(result.restored,1); assert.equal(result.partial,true); assert.match(result.failures[0],/Grouping/);
  const restored=[...b.tabs.values()].find(t=>t.windowId===result.windowIds[0]); assert.equal(restored.groupId,-1);
});
test('an interrupted restore is reported, its tabs kept, and its windows organized when the worker recovers',async()=>{
  const b=browser({autoGroup:false}); await b.drain();
  const win=await b.chrome.windows.create({url:'https://restored.com',focused:false}); await b.drain();
  b.session.restoreInProgress=true; b.session.restoreWindowIds=[win.id]; b.settings.autoGroup=true;
  await b.restartWorker();
  assert.ok(b.tabs.has(win.tabs[0].id)); assert.equal(b.groups.get(b.tabs.get(win.tabs[0].id).groupId).title,'restored');
  assert.match(b.session.lastError.message,/interrupted/); assert.equal(b.session.restoreInProgress,false);
});
test('collapsed groups and inactive window selections survive restore',async()=>{
  const b=browser(); await b.drain(); const saved=sample();
  saved.windows[0].groups[0].collapsed=true; saved.windows[0].tabs[0].active=false;
  saved.windows[0].tabs.push({url:'https://active.com',groupKey:null,active:true}); b.local.snapshots=[saved];
  const result=await b.request('restoreSnapshot',{snapshotId:'sample'});
  const group=[...b.groups.values()].find(g=>g.windowId===result.windowIds[0]); assert.equal(group.collapsed,true); assert.equal(result.partial,false);
});
test('non-restorable imports cannot execute javascript or extension URLs',async()=>{
  const b=browser(); await b.drain(); const saved=sample();
  saved.windows[0].tabs[0].url='javascript:alert(1)';
  await b.request('importSnapshots',{data:{snapshots:[saved]}});
  await assert.rejects(b.request('restoreSnapshot',{snapshotId:'sample'}),/No HTTP/); assert.equal(b.windows.size,1);
});
test('private windows and their URLs are excluded from snapshots and durable preferences',async()=>{
  const b=browser({autoGroup:false}); await b.drain(); b.tabs.get(2).incognito=true;
  b.windows.set(2,{id:2,incognito:true,focused:false,type:'normal'}); b.tabs.get(2).windowId=2; b.groups.get(20).windowId=2;
  await b.request('captureNow');
  assert.equal(b.local.snapshots[0].windows.length,1); assert.ok(!JSON.stringify(b.local).includes('two.com'));
});
test('retention trims oldest snapshots without dropping the newest',async()=>{
  const b=browser({snapshotMax:2}); await b.drain(); b.local.snapshots=[sample({id:'first'}),sample({id:'oldest'})];
  const result=await b.request('captureNow'); assert.equal(b.local.snapshots.length,2); assert.equal(b.local.snapshots[0].id,result.snapshotId); assert.equal(b.local.snapshots[1].id,'first');
});
test('startup repairs a stale auto-collapse alarm',async()=>{
  const b=browser(); await b.drain();
  b.alarms.set('tabfolio-auto-collapse',{periodInMinutes:60});
  b.chrome.runtime.onStartup.emit(); await b.drain();
  assert.equal(b.alarms.get('tabfolio-auto-collapse').periodInMinutes,1);
});

test('installation waits for callback-based menu removal on Chrome 116',async()=>{
  const b=browser(); await b.drain(); let removed=false; const created=[];
  b.chrome.contextMenus.removeAll=callback=>{setImmediate(()=>{removed=true;callback();});};
  b.chrome.contextMenus.create=(properties,callback)=>{
    assert.equal(removed,true);
    if(properties.parentId)assert.ok(created.some(item=>item.id===properties.parentId),'parent is created before its children');
    created.push(properties);setImmediate(callback);
  };
  b.chrome.runtime.onInstalled.emit({reason:'update'});await b.drain();
  assert.equal(created.length,6);assert.equal(new Set(created.map(item=>item.id)).size,6);
  assert.equal(created[0].title,'TabFolio');assert.equal(created[0].parentId,undefined);
  const top=created.filter(item=>item.parentId===created[0].id);
  assert.deepEqual(top.map(item=>item.title),['Open tab panel','Add this site to','Exclude this domain','Collapse idle groups']);
  assert.deepEqual(created.filter(item=>item.parentId==='atg-add-to').map(item=>item.title),['Create a group in Settings…']);
  assert.ok(!created.some(item=>/Organize/.test(item.title)),'Organize all tabs is no longer a menu item');
  assert.deepEqual(b.errors,[]);assert.ok(!b.local.snapshots);
});

test('browser startup gives reused group IDs a fresh idle grace period',async()=>{
  const b=browser();await b.drain();b.storage.groupActivity={20:START};b.at(30);
  b.chrome.runtime.onStartup.emit();await b.drain();await b.scan();assert.equal(b.isCollapsed(20),false);
  b.at(39.99);await b.scan();assert.equal(b.isCollapsed(20),false);
  b.at(40);await b.scan();assert.equal(b.isCollapsed(20),true);
});
test('refreshing the panel with unmatched groups does not write state again',async()=>{
  const b=browser();await b.drain();let writes=0;
  const set=b.chrome.storage.session.set;
  b.chrome.storage.session.set=async patch=>{writes++;return set(patch);};
  await b.request('getModel');await b.request('getModel');
  assert.equal(writes,0);
});

test('Keep expanded follows the group name through a restart that assigns new group IDs',async()=>{
  const b=browser();await b.drain();await b.request('keepExpanded',{groupId:20,keepExpanded:true});
  assert.deepEqual(b.local.keepExpanded,['two']);
  const group=structuredClone(b.groups.get(20)),tab=structuredClone(b.tabs.get(2));
  b.groups.delete(20);b.tabs.delete(2);await b.restartBrowser();
  b.groups.set(99,{...group,id:99});b.tabs.set(2,{...tab,groupId:99});
  b.storage.groupActivity={99:b.now};b.at(60);await b.scan();assert.equal(b.isCollapsed(99),false);
  await b.request('keepExpanded',{groupId:99,keepExpanded:false});assert.deepEqual(b.local.keepExpanded,[]);
});
test('concurrent incoming tabs for one site all join a single group',async()=>{
  const b=browser();await b.drain();
  const created=await Promise.all(Array.from({length:20},(_,i)=>b.chrome.tabs.create({url:`https://youtube.com/watch?v=${i}`,active:false})));await b.drain();
  const ids=new Set(created.map(tab=>b.tabs.get(tab.id).groupId));
  assert.equal(ids.size,1);assert.equal(b.groups.get([...ids][0]).title,'youtube');assert.deepEqual(b.errors,[]);
});
