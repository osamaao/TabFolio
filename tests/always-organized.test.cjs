const assert = require('node:assert/strict');
const {test} = require('node:test');
const {browser} = require('./browser.cjs');

// The harness starts with window 1: tab 1 one.com in group 10 "one", tab 2
// two.com in group 20 "two", and an ungrouped new tab 3. That is already organized.
async function open(b, url, options = {}) { const tab = await b.chrome.tabs.create({url, active:false, ...options}); await b.drain(); return b.tabs.get(tab.id); }
const title = (b, tab) => b.groups.get(b.tabs.get(tab.id ?? tab).groupId)?.title ?? null;
function groupOrder(b, windowId = 1) {
  const tabs = [...b.tabs.values()].filter(t => t.windowId === windowId && t.groupId >= 0).sort((a, c) => a.index - c.index);
  return [...new Set(tabs.map(t => b.groups.get(t.groupId).title))];
}
// Counts every native edit so tests can prove a converged window is left alone.
function countEdits(b) {
  const counter = {edits: 0};
  for (const [area, names] of [['tabs', ['group', 'ungroup', 'move']], ['tabGroups', ['update', 'move']]]) {
    for (const name of names) {
      const original = b.chrome[area][name];
      b.chrome[area][name] = async (...args) => { counter.edits++; return original.apply(b.chrome[area], args); };
    }
  }
  return counter;
}

test('new tabs join their site group, new sites get a named group, and groups stay A–Z', async () => {
  const b = browser(); await b.drain();
  const one = await open(b, 'https://www.one.com/more');
  assert.equal(one.groupId, 10);
  const apple = await open(b, 'https://apple-pie.com/');
  const zebra = await open(b, 'https://zebra.org/');
  assert.equal(title(b, apple), 'apple-pie');
  assert.equal(title(b, zebra), 'zebra');
  assert.deepEqual(groupOrder(b), ['apple-pie', 'one', 'two', 'zebra']);
  assert.deepEqual(b.errors, []);
});

test('navigating a tab moves it to its new site and the emptied group disappears', async () => {
  const b = browser(); await b.drain();
  await b.chrome.tabs.update(1, {url:'https://two.com/now'}); await b.drain();
  assert.equal(b.tabs.get(1).groupId, 20);
  assert.equal(b.groups.has(10), false);
  await b.chrome.tabs.update(3, {url:'https://alpha.dev/'}); await b.drain();
  assert.equal(title(b, 3), 'alpha');
  assert.deepEqual(groupOrder(b), ['alpha', 'two']);
});

test('a tab dragged into another group, out of its group, or into a new group snaps back', async () => {
  const b = browser(); await b.drain();
  // Chrome removes the emptied group, so the tab returns to a new "one" group.
  await b.chrome.tabs.group({tabIds:1, groupId:20}); await b.drain();
  assert.equal(title(b, 1), 'one', 'dragged into another group');
  assert.notEqual(b.tabs.get(1).groupId, 20);
  await b.chrome.tabs.ungroup(2); await b.drain();
  assert.equal(title(b, 2), 'two', 'dragged out of its group');
  const extra = await open(b, 'https://one.com/extra');
  const made = await b.chrome.tabs.group({tabIds:[1, 2]}); await b.drain();
  // The hand-made group either disappears or is reused under a site name.
  assert.equal(b.groups.get(made)?.title ?? 'two', 'two');
  assert.deepEqual([...b.groups.values()].map(g => g.title).sort(), ['one', 'two']);
  assert.equal(b.tabs.get(1).groupId, b.tabs.get(extra.id).groupId);
  assert.equal(title(b, 1), 'one');
  assert.equal(title(b, 2), 'two');
  assert.deepEqual(b.errors, []);
});

test('renaming a site group puts the name back and keeps the group, color and members', async () => {
  const b = browser(); await b.drain();
  await b.chrome.tabGroups.update(10, {title:'My stuff', color:'red'}); await b.drain();
  assert.equal(b.groups.get(10).title, 'one');
  assert.equal(b.groups.get(10).color, 'red');
  assert.equal(b.tabs.get(1).groupId, 10);
});

test('a group dragged out of A–Z order is sorted again', async () => {
  const b = browser(); await b.drain();
  await b.chrome.tabGroups.move(10, {index:-1}); await b.drain();
  assert.deepEqual(groupOrder(b), ['one', 'two']);
});

test('a hand-made mixed group is split; the site with most tabs keeps the group under its name', async () => {
  const b = browser({autoGroup:false}); await b.drain();
  const tabs = [];
  for (const url of ['https://github.com/a', 'https://arxiv.org/abs/1', 'https://github.com/b']) tabs.push(await open(b, url));
  const research = await b.chrome.tabs.group({tabIds:tabs.map(t => t.id)});
  await b.chrome.tabGroups.update(research, {title:'Thesis research', color:'purple'}); await b.drain();
  assert.equal(b.groups.get(research).title, 'Thesis research', 'nothing moves while automatic grouping is off');
  b.settings.autoGroup = true; await b.organize();
  assert.equal(b.groups.get(research).title, 'github');
  assert.equal(b.groups.get(research).color, 'purple');
  assert.equal(b.tabs.get(tabs[0].id).groupId, research);
  assert.equal(b.tabs.get(tabs[2].id).groupId, research);
  assert.equal(title(b, tabs[1]), 'arxiv');
  assert.deepEqual(groupOrder(b), ['arxiv', 'github', 'one', 'two']);
});

test('non-web pages and excluded sites are ungrouped; excluding a site from the menu ungroups it', async () => {
  const b = browser(); await b.drain();
  await b.chrome.tabs.group({tabIds:3, groupId:10}); await b.drain();
  assert.equal(b.tabs.get(3).groupId, -1);
  const other = await open(b, 'https://www.one.com/other');
  assert.equal(other.groupId, 10);
  b.chrome.contextMenus.onClicked.emit({menuItemId:'atg-exclude'}, structuredClone(b.tabs.get(1))); await b.drain();
  assert.deepEqual(b.settings.excludedDomains, ['one.com']);
  // Saving settings in Chrome emits a sync change, which reconciles every window.
  b.chrome.storage.onChanged.emit({excludedDomains:{newValue:['one.com']}}, 'sync'); await b.drain();
  assert.equal(b.tabs.get(1).groupId, -1);
  assert.equal(b.tabs.get(other.id).groupId, -1);
  assert.equal(b.groups.has(10), false);
});

test('pinned and private tabs are never grouped or moved', async () => {
  const b = browser(); await b.drain();
  const pinned = await open(b, 'https://two.com/pinned', {pinned:true});
  const hidden = await b.chrome.tabs.create({url:'https://two.com/private', active:false});
  b.tabs.get(hidden.id).incognito = true; await b.drain(); await b.organize();
  assert.equal(b.tabs.get(pinned.id).groupId, -1);
  assert.equal(b.tabs.get(hidden.id).groupId, -1);
});

test('sites sharing a short label use full domains and return to the short label when alone', async () => {
  const b = browser(); await b.drain();
  const google = await open(b, 'https://docs.google.com/a');
  assert.equal(title(b, google), 'docs');
  const github = await open(b, 'https://docs.github.com/b');
  assert.equal(title(b, google), 'docs.google.com');
  assert.equal(title(b, github), 'docs.github.com');
  assert.notEqual(b.tabs.get(google.id).groupId, b.tabs.get(github.id).groupId);
  await b.chrome.tabs.remove(github.id); await b.chrome.tabs.update(1, {url:'https://one.com/again'}); await b.drain();
  assert.equal(title(b, google), 'docs');
});

test('each window is organized on its own and tabs never change windows', async () => {
  const b = browser(); await b.drain();
  const win = await b.chrome.windows.create({url:'https://one.com/elsewhere', focused:false}); await b.drain();
  const tab = b.tabs.get(win.tabs[0].id);
  assert.equal(tab.windowId, win.id);
  assert.equal(title(b, tab), 'one');
  assert.notEqual(tab.groupId, 10);
  assert.equal(b.groups.get(tab.groupId).windowId, win.id);
});

test('nothing moves while automatic grouping is off or paused, and resuming organizes', async () => {
  for (const mode of ['off', 'paused']) {
    const b = browser({autoGroup:mode !== 'off'}); await b.drain();
    if (mode === 'paused') await b.request('pause', {minutes:15});
    await b.chrome.tabs.group({tabIds:1, groupId:20}); await b.drain();
    const tab = await open(b, 'https://new.site/');
    assert.equal(b.tabs.get(1).groupId, 20);
    assert.equal(tab.groupId, -1);
    if (mode === 'off') { b.settings.autoGroup = true; b.chrome.storage.onChanged.emit({autoGroup:{newValue:true}}, 'sync'); await b.drain(); }
    else await b.request('pause', {minutes:0});
    assert.equal(title(b, 1), 'one', mode);
    assert.equal(title(b, tab), 'new', mode);
    assert.deepEqual(b.errors, []);
  }
});

test('the minute alarm reorganizes after a pause expires', async () => {
  const b = browser(); await b.drain();
  await b.request('pause', {minutes:15});
  const tab = await open(b, 'https://later.site/');
  assert.equal(tab.groupId, -1);
  b.at(16);
  b.chrome.alarms.onAlarm.emit({name:'tabfolio-auto-collapse'}); await b.drain();
  assert.equal(title(b, tab), 'later');
});

for (const reason of ['install', 'update', 'chrome_update', 'shared_module_update']) {
  test(`${reason} never reorganizes while automatic grouping is off`, async () => {
    const b = browser({autoGroup:false, snapshotsEnabled:false}); await b.drain();
    const tabs = [];
    for (const url of ['https://github.com/a', 'https://nytimes.com/b']) tabs.push(await open(b, url));
    const research = await b.chrome.tabs.group({tabIds:tabs.map(t => t.id)});
    await b.chrome.tabGroups.update(research, {title:'Thesis research'}); await b.drain();
    await b.restartBrowser();
    b.chrome.runtime.onInstalled.emit({reason}); await b.drain();
    for (const tab of tabs) assert.equal(title(b, tab), 'Thesis research');
    assert.deepEqual(b.errors, []);
  });
}

test('install organizes existing tabs when automatic grouping is on, before the first snapshot', async () => {
  const b = browser({autoGroup:false}); await b.drain();
  const tab = await open(b, 'https://github.com/a');
  b.settings.autoGroup = true;
  b.chrome.runtime.onInstalled.emit({reason:'install'}); await b.drain();
  assert.equal(title(b, tab), 'github');
  const saved = b.local.snapshots[0].windows[0];
  const savedTab = saved.tabs.find(t => t.url === 'https://github.com/a');
  assert.equal(saved.groups.find(g => g.key === savedTab.groupKey).title, 'github');
});

test('Organize now works while off or paused, without changing settings, and repeats as a no-op', async () => {
  const b = browser({autoGroup:false}); await b.drain();
  await b.request('pause', {minutes:30});
  const article = 'https://magazine.sebastianraschka.com/p/building-reasoning-models';
  await b.chrome.tabGroups.update(10, {title:'google'});
  await b.chrome.tabs.update(1, {url:article}); await b.drain();
  const result = await b.request('organizeAllTabs');
  assert.equal(title(b, 1), 'sebastianraschka');
  assert.equal(result.partial, false);
  assert.match(result.message, /^Checked 3 tab\(s\) across all windows\. Renamed 1 group\(s\)\.$/);
  assert.equal(b.settings.autoGroup, false);
  assert.ok(b.local.pauseUntil > b.now);
  const counter = countEdits(b);
  const again = await b.request('organizeAllTabs');
  assert.equal(counter.edits, 0);
  assert.match(again.message, /Everything is already organized/);
  assert.equal(b.session.lastError, undefined, 'the panel shows the result; no stored notice');
});

test('a drag in progress is retried once Chrome allows edits again', async () => {
  const b = browser(); await b.drain();
  const group = b.chrome.tabs.group;
  b.chrome.tabs.group = async () => { throw Error('Tabs cannot be edited right now (user may be dragging a tab).'); };
  const tab = await open(b, 'https://dragged.site/');
  assert.equal(tab.groupId, -1);
  assert.deepEqual(b.errors, []);
  b.chrome.tabs.group = group;
  await new Promise(resolve => setTimeout(resolve, 600)); await b.drain();
  assert.equal(title(b, tab), 'dragged');
});

test('a drag retry covers every window that hit a drag, not only the first', async () => {
  const b = browser(); await b.drain();
  const second = await b.chrome.windows.create({url:'chrome://newtab/', focused:false}); await b.drain();
  const group = b.chrome.tabs.group; let dragging = true;
  b.chrome.tabs.group = async (...args) => {
    if (dragging) throw Error('Tabs cannot be edited right now (user may be dragging a tab).');
    return group.apply(b.chrome.tabs, args);
  };
  // The second window hits the drag while the first window's retry is pending.
  const first = await open(b, 'https://alpha.site/');
  const other = await b.chrome.tabs.create({url:'https://beta.site/', windowId:second.id, active:false}); await b.drain();
  dragging = false;
  await new Promise(resolve => setTimeout(resolve, 600)); await b.drain();
  assert.equal(title(b, first), 'alpha');
  assert.equal(title(b, other.id), 'beta');
  assert.deepEqual(b.errors, []);
});

test('failures are reported by Organize now and repaired by the next pass', async () => {
  const b = browser({autoGroup:false}); await b.drain();
  const tab = await open(b, 'https://broken.site/');
  const update = b.chrome.tabGroups.update;
  b.chrome.tabGroups.update = async () => { throw Error('Naming unavailable'); };
  const result = await b.request('organizeAllTabs');
  assert.equal(result.partial, true);
  assert.match(result.message, /Naming unavailable/);
  assert.equal(b.session.lastError, undefined);
  assert.ok(b.tabs.get(tab.id).groupId >= 0);
  b.chrome.tabGroups.update = update;
  await b.request('organizeAllTabs');
  assert.equal(title(b, tab), 'broken');
});

test('restored snapshots are organized like every other window when automatic grouping is on', async () => {
  const b = browser(); await b.drain();
  b.local.snapshots = [{version:2, id:'s', timestamp:0, name:'', windows:[{focused:true,
    groups:[{key:'g', title:'Old name', color:'blue', collapsed:false}],
    tabs:[{url:'https://one.com/a', groupKey:'g'}, {url:'https://two.com/b', groupKey:'g'}]}]}];
  const result = await b.request('restoreSnapshot', {snapshotId:'s'});
  const restored = [...b.tabs.values()].filter(t => t.windowId === result.windowIds[0]);
  assert.deepEqual(restored.map(t => title(b, t)).sort(), ['one', 'two']);
  assert.deepEqual(groupOrder(b, result.windowIds[0]), ['one', 'two']);
});

test('legacy manual-ownership data is removed and Keep expanded choices are kept', async () => {
  const b = browser(); await b.drain();
  b.local.groupPreferences = [{mode:'manual', title:'two', keepExpanded:true, signature:'x'}, {mode:'auto', title:'one', keepExpanded:false}];
  b.local.manualTabUrls = ['https://one.com/'];
  b.session.automationState = {groups:{}};
  b.settings.sortAlpha = false;
  b.chrome.runtime.onInstalled.emit({reason:'update'}); await b.drain();
  assert.deepEqual(b.local.keepExpanded, ['two']);
  for (const key of ['groupPreferences', 'manualTabUrls']) assert.equal(key in b.local, false);
  assert.equal('automationState' in b.session, false);
  assert.equal('sortAlpha' in b.settings, false);
});

test('generic sites group under their short name across subdomains, ports and hosts', async () => {
  const sites = [
    ['example', 'https://app.example.com/a', 'https://blog.example.com/b'],
    ['example', 'https://portal.example.co.uk/a', 'https://www.example.co.uk/b'],
    ['github', 'https://github.com/a', 'https://www.github.com/b'],
    ['docs', 'https://docs.google.com/a', 'https://docs.google.com/b'],
    ['outlook', 'https://outlook.office.com/a', 'https://outlook.office.com/b'],
    ['localhost', 'http://localhost:3000/a', 'http://localhost:8080/b'],
    ['127.0.0.1', 'http://127.0.0.1:3000/a', 'http://127.0.0.1:8080/b'],
    ['[::1]', 'http://[::1]:3000/a', 'http://[::1]:8080/b']];
  for (const [name, first, second] of sites) {
    const b = browser(); await b.drain();
    const a = await open(b, first), c = await open(b, second);
    assert.equal(title(b, a), name, first);
    assert.equal(b.tabs.get(a.id).groupId, b.tabs.get(c.id).groupId, first);
  }
});

test('100 tabs converge to one group per site in A–Z order, and a repeat makes no edits', async () => {
  const b = browser(); await b.drain();
  await Promise.all(Array.from({length:100}, (_, i) => b.chrome.tabs.create({url:`https://site${i % 10}.com/page${i}`, active:false}))); await b.drain();
  const titles = groupOrder(b);
  assert.deepEqual(titles, ['one', ...Array.from({length:10}, (_, i) => `site${i}`), 'two']);
  assert.equal(b.groups.size, 12);
  const counter = countEdits(b);
  await b.organize();
  assert.equal(counter.edits, 0);
  assert.deepEqual(b.errors, []);
});
