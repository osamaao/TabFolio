const assert = require('node:assert/strict');
const {test} = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {parseHTML} = require('linkedom');
const {browser} = require('./browser.cjs');

async function page(name, settings={}) {
  const b=browser(settings); await b.drain();
  const html=fs.readFileSync(path.join(__dirname,'..',name+'.html'),'utf8');
  const {document,window}=parseHTML(html);
  // LinkeDOM is a DOM parser, not a rendering engine. Supply the small browser
  // primitives absent from it; production scripts and worker handlers are real.
  let active=document.body;
  Object.defineProperty(document,'activeElement',{get:()=>active});
  window.HTMLElement.prototype.focus=function(){active=this;};
  window.HTMLElement.prototype.showModal=function(){this.setAttribute('open','');this._returnFocus=active;};
  window.HTMLElement.prototype.close=function(value=''){this.returnValue=value;this.removeAttribute('open');active=this._returnFocus||document.body;this.dispatchEvent(new window.Event('close'));};
  Object.defineProperty(window.HTMLSelectElement.prototype,'value',{
    configurable:true,
    get(){return [...this.options].find(o=>o.selected)?.value??this.options[0]?.value??'';},
    set(value){for(const o of this.options)o.removeAttribute('selected');[...this.options].find(o=>o.value===String(value))?.setAttribute('selected','');}
  });
  b.chrome.runtime.sendMessage=async message=>{
    try{return {success:true,...await b.request(message.action,message)};}
    catch(err){return {success:false,error:err.message};}
  };
  b.chrome.runtime.openOptionsPage=async()=>{};
  const context=vm.createContext({document,chrome:b.chrome,URL,TextEncoder,crypto:require('node:crypto').webcrypto,Blob,console,
    Date:class extends Date {static now(){return b.now;}},
    setTimeout:()=>0,clearTimeout(){},setInterval:()=>0});
  for(const script of document.querySelectorAll('script[src]')) vm.runInContext(fs.readFileSync(path.join(__dirname,'..',script.getAttribute('src')),'utf8'),context);
  const settle=async()=>{for(let i=0;i<8;i++){await b.drain();await new Promise(r=>setImmediate(r));}};
  await settle();
  return {b,document,context,settle,$:id=>document.getElementById(id),
    async fire(el,type,extra={}){const event=new window.Event(type,{bubbles:true,cancelable:true});Object.assign(event,extra);el.dispatchEvent(event);await settle();},
    async render(){await vm.runInContext('refresh()',context);await settle();},
    button(text){return [...document.querySelectorAll('button')].find(el=>el.textContent===text);}
  };
}

test('panel renders live tabs, searches group/title/URL, and focuses the result',async()=>{
  const p=await page('panel');
  assert.match(p.$('resultCount').textContent,/3 tab/); assert.equal(p.document.querySelectorAll('.tab-focus').length,3);
  p.$('search').value='two.com'; await p.fire(p.$('search'),'input'); assert.equal(p.document.querySelectorAll('.tab-focus').length,1);
  await p.fire(p.document.querySelector('.tab-focus'),'click'); assert.equal(p.b.tabs.get(2).active,true);
  p.$('search').value='does-not-exist'; await p.fire(p.$('search'),'input'); assert.match(p.$('results').textContent,/No tabs match/);
});
test('keyboard search and result navigation select usable controls',async()=>{
  const p=await page('panel'); await p.fire(p.document,'keydown',{key:'/'}); assert.equal(p.document.activeElement,p.$('search'));
  await p.fire(p.document,'keydown',{key:'ArrowDown'}); assert.ok(p.document.activeElement.classList.contains('tab-focus'));
});
test('panel group controls persist Keep expanded and a timed pause',async()=>{
  const p=await page('panel');
  p.document.querySelector('.group-options').setAttribute('open','');
  const keep=p.document.querySelector('.group-options input[type=checkbox]'); keep.focus();keep.checked=true; await p.fire(keep,'change');
  assert.deepEqual(p.b.local.keepExpanded,['one']);
  assert.equal(p.document.activeElement,p.document.querySelector('.group-options input[type=checkbox]'));
  p.$('pause').value='30'; await p.fire(p.$('pause'),'change'); assert.match(p.$('automationStatus').textContent,/Paused/);
});
test('a stored background notice is shown once, never replaces action results, and can be dismissed',async()=>{
  const p=await page('panel');
  await p.b.chrome.storage.session.set({lastError:{id:'n1',message:'Snapshot failed'}});await p.render();
  assert.match(p.$('status').textContent,/Snapshot failed/);assert.equal(p.$('status').classList.contains('error'),true);
  assert.ok(p.$('dismissNotice'));
  // An action's own result stays visible after the refresh that follows it.
  const keep=p.document.querySelector('.group-options input[type=checkbox]');keep.checked=true;await p.fire(keep,'change');
  assert.match(p.$('status').textContent,/This group will stay expanded/);assert.equal(p.$('status').classList.contains('error'),false);
  await p.render();assert.match(p.$('status').textContent,/This group will stay expanded/);
  // Dismissing removes the stored notice.
  await p.b.chrome.storage.session.set({lastError:{id:'n2',message:'Grouping failed'}});await p.render();
  assert.match(p.$('status').textContent,/Grouping failed/);
  await p.fire(p.$('dismissNotice'),'click');
  assert.equal(p.b.session.lastError,undefined);assert.equal(p.$('status').hidden,true);
  await p.render();assert.equal(p.$('status').hidden,true);
});
test('a notice dismissed elsewhere disappears, and a stale dismissal keeps a newer notice',async()=>{
  const p=await page('panel');
  await p.b.chrome.storage.session.set({lastError:{id:'n1',message:'First'}});await p.render();
  await p.b.request('dismissError',{id:'n1'});await p.render();
  assert.equal(p.$('status').hidden,true);
  await p.b.chrome.storage.session.set({lastError:{id:'n2',message:'Second'}});
  await p.b.request('dismissError',{id:'n1'});
  assert.equal(p.b.session.lastError.id,'n2');
  await p.render();assert.match(p.$('status').textContent,/Second/);
});
test('duplicate review starts unselected and protects active copies',async()=>{
  const p=await page('panel',{autoGroup:false});
  await p.b.chrome.tabs.create({url:'https://one.com/',active:false});await p.settle();await p.render();
  await p.fire(p.$('duplicatesView'),'click');
  const checks=[...p.document.querySelectorAll('.tab-row input[type=checkbox]')]; assert.equal(checks.length,2); assert.ok(checks.some(c=>c.disabled));assert.ok(checks.every(c=>!c.checked));
  const candidate=checks.find(c=>!c.disabled);candidate.checked=true;await p.fire(candidate,'change');assert.equal(p.$('closeSelected').disabled,false);
  await p.fire(p.$('closeSelected'),'click');assert.ok(p.document.querySelector('dialog[open]'));assert.equal(p.b.tabs.size,4);
  await p.fire(p.button('Close tabs'),'click');assert.equal(p.b.tabs.size,3);assert.match(p.$('status').textContent,/Closed 1/);
});
test('settings save updates real worker settings and persists the custom delay',async()=>{
  const p=await page('settings');assert.equal(Number(p.$('autoCollapseDelay').value),10);
  p.$('autoCollapseDelay').value='17';p.$('excludedDomains').value='https://example.com/path\nlocalhost';
  await p.fire(p.$('settingsForm'),'submit');assert.equal(p.b.settings.autoCollapseDelay,17);assert.deepEqual(p.b.settings.excludedDomains,['example.com','localhost']);assert.match(p.$('status').textContent,/saved/);
});
test('Organize now is hidden while automation runs and offered while paused or off',async()=>{
  const p=await page('panel');
  assert.equal(p.$('organizeAllTabs'),null);assert.equal(p.$('organizeNow').hidden,true);
  assert.match(p.$('automationStatus').textContent,/Automation active/);
  p.$('pause').value='30';await p.fire(p.$('pause'),'change');assert.equal(p.$('organizeNow').hidden,false);
  p.$('pause').value='0';await p.fire(p.$('pause'),'change');assert.equal(p.$('organizeNow').hidden,true);
  const off=await page('panel',{autoGroup:false});
  assert.match(off.$('automationStatus').textContent,/Automatic grouping is off/);assert.equal(off.$('organizeNow').hidden,false);
});
test('Organize now checks every window regardless of panel scope and search, without changing settings',async()=>{
  const p=await page('panel',{autoGroup:false});
  const article='https://magazine.sebastianraschka.com/p/building-reasoning-models';
  await p.b.chrome.tabGroups.update(10,{title:'google'});
  await p.b.chrome.tabs.update(1,{url:article});
  await p.b.chrome.tabs.update(3,{url:'https://github.com/current'});
  const win=await p.b.chrome.windows.create({url:'https://github.com/elsewhere',focused:false});await p.settle();
  p.$('search').value='not-visible';await p.fire(p.$('search'),'input');
  const send=p.b.chrome.runtime.sendMessage;let request;
  p.b.chrome.runtime.sendMessage=async message=>{if(message.action==='organizeAllTabs')request=message;return send(message);};
  await p.fire(p.$('organizeNow'),'click');
  assert.deepEqual(Object.keys(request),['action']);
  const current=p.b.tabs.get(3),other=p.b.tabs.get(win.tabs[0].id);
  assert.equal(p.b.groups.get(current.groupId).title,'github');assert.equal(p.b.groups.get(other.groupId).title,'github');
  assert.notEqual(current.groupId,other.groupId);assert.equal(other.windowId,win.id);
  assert.equal(p.b.groups.get(p.b.tabs.get(1).groupId).title,'sebastianraschka');
  assert.equal(p.b.settings.autoGroup,false);assert.match(p.$('status').textContent,/Checked/);
  assert.equal(p.$('organizeNow').hidden,false);assert.equal(p.$('organizeNow').disabled,false);
});
test('Organize now blocks repeated clicks while pending and recovers from partial and failed results',async()=>{
  const p=await page('panel',{autoGroup:false});const send=p.b.chrome.runtime.sendMessage;
  let finish,calls=0;
  p.b.chrome.runtime.sendMessage=async message=>{
    if(message.action==='organizeAllTabs'){calls++;return new Promise(resolve=>{finish=resolve;});}
    return send(message);
  };
  await p.fire(p.$('organizeNow'),'click');
  assert.equal(p.$('organizeNow').disabled,true);
  assert.equal(p.$('organizeNow').textContent,'Organizing…');assert.equal(p.$('organizeNow').getAttribute('aria-busy'),'true');
  await p.fire(p.$('organizeNow'),'click');assert.equal(calls,1);
  finish({success:true,partial:true,message:'Moved 1 tab. <img src=x onerror=alert(1)> failed.'});await p.settle();
  assert.equal(p.$('status').classList.contains('error'),true);assert.equal(p.$('status').querySelector('img'),null);
  assert.equal(p.$('organizeNow').textContent,'Organize now');assert.equal(p.$('organizeNow').getAttribute('aria-busy'),'false');
  assert.equal(p.$('organizeNow').disabled,false);
  await p.fire(p.$('organizeNow'),'click');finish({success:false,error:'<img src=x onerror=alert(1)> unavailable'});await p.settle();
  assert.match(p.$('status').textContent,/unavailable/);assert.equal(p.$('status').querySelector('img'),null);
  assert.equal(p.$('organizeNow').disabled,false);
});
test('Organize now is disabled during restoration',async()=>{
  const p=await page('panel',{autoGroup:false});await p.b.chrome.storage.session.set({restoreInProgress:true});await p.render();
  assert.equal(p.$('organizeNow').disabled,true);
  let calls=0;const send=p.b.chrome.runtime.sendMessage;
  p.b.chrome.runtime.sendMessage=async message=>{if(message.action==='organizeAllTabs')calls++;return send(message);};
  await p.fire(p.$('organizeNow'),'click');assert.equal(calls,0);
  await p.b.chrome.storage.session.set({restoreInProgress:false});await p.render();assert.equal(p.$('organizeNow').disabled,false);
});
test('Settings saves, reloads and validates your groups, and no longer has an Organize button',async()=>{
  const p=await page('settings');assert.equal(p.$('organizeAllTabs'),null);
  p.$('groupRules').value='Sprint: https://www.atlassian.net/x, github.com\n\n  Reading :arxiv.org';
  await p.fire(p.$('settingsForm'),'submit');
  assert.deepEqual(p.b.settings.groupRules,[{name:'Sprint',domains:['atlassian.net','github.com']},{name:'Reading',domains:['arxiv.org']}]);
  assert.match(p.$('status').textContent,/saved/);
  const again=await page('settings',{groupRules:p.b.settings.groupRules});
  assert.equal(again.$('groupRules').value,'Sprint: atlassian.net, github.com\nReading: arxiv.org');
  for(const [text,error] of [['no colon here',/Line 1: start with a group name/],['Sprint: not a domain',/Line 1: list valid domains/],
    ['A: one.com\nB: one.com',/Line 2: one.com is already in "A"/],['A: one.com\na: two.com',/Line 2: "a" is already used/]]){
    again.$('groupRules').value=text;await again.fire(again.$('settingsForm'),'submit');
    assert.match(again.$('status').textContent,error);assert.equal(again.$('status').classList.contains('error'),true);
  }
  assert.deepEqual(again.b.settings.groupRules,p.b.settings.groupRules);
});
test('the panel offers no manual-ownership controls',async()=>{
  const p=await page('panel');
  for(const id of ['mergeGroups','sortGroups','undo'])assert.equal(p.$(id),null);
  for(const text of ['Move','Rename'])assert.equal(p.button(text),undefined);
  assert.equal(p.document.querySelector('.group-options select'),null);
  assert.equal(p.document.querySelectorAll('.group-options input[type=checkbox]').length,2);
});
test('settings no longer offer a separate A–Z sorting switch',async()=>{
  const p=await page('settings');assert.equal(p.$('sortAlpha'),null);
  await p.fire(p.$('settingsForm'),'submit');assert.equal('sortAlpha' in p.b.settings,false);
});
test('snapshot manager can capture with scheduling off and preview/restore a group',async()=>{
  const p=await page('snapshots',{snapshotsEnabled:false});assert.match(p.$('snapshots').textContent,/first snapshot/);
  await p.fire(p.$('capture'),'click');assert.equal(p.b.local.snapshots.length,1);assert.match(p.$('snapshotCount').textContent,/1 saved/);
  const card=p.document.querySelector('.snapshot');card.open=true;await p.fire(card,'toggle');
  assert.ok(p.button('Restore group'));await p.fire(p.button('Restore group'),'click');assert.ok(p.document.querySelector('dialog[open]'));
  await p.fire(p.button('Restore'),'click');assert.equal(p.b.windows.size,2);assert.match(p.$('status').textContent,/Restored 1 of 1/);
});
test('snapshot manager loads around an unreadable saved snapshot and offers to export or delete it',async()=>{
  const p=await page('snapshots');
  p.b.local.snapshots=[{name:'old',timestamp:1,groups:'not a list'},{version:2,id:'ok',timestamp:2,windows:[{groups:[],tabs:[{url:'https://ok.com/'}]}]}];
  await p.render();
  assert.match(p.$('snapshotCount').textContent,/1 saved/);assert.equal(p.$('unreadable').hidden,false);
  assert.match(p.$('unreadableText').textContent,/1 saved snapshot\(s\) could not be read/);
  assert.equal(p.b.local.snapshotQuarantine.length,1);
  await p.fire(p.$('deleteUnreadable'),'click');await p.fire(p.button('Delete unreadable'),'click');
  assert.equal(p.b.local.snapshotQuarantine,undefined);assert.equal(p.$('unreadable').hidden,true);assert.equal(p.b.local.snapshots.length,1);
});
test('snapshot deletion requires confirmation and cancel preserves the backup',async()=>{
  const p=await page('snapshots');await p.fire(p.$('capture'),'click');const card=p.document.querySelector('.snapshot');card.open=true;await p.fire(card,'toggle');
  await p.fire(p.button('Delete snapshot'),'click');await p.fire(p.button('Cancel'),'click');assert.equal(p.b.local.snapshots.length,1);
});
