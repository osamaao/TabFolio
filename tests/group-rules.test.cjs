const assert = require('node:assert/strict');
const {test} = require('node:test');
const TF = require('../core.js');
const {browser} = require('./browser.cjs');

// The harness starts with window 1: tab 1 one.com in group "one", tab 2
// two.com in group "two", and an ungrouped new tab 3.
async function open(b, url) { const tab = await b.chrome.tabs.create({url, active:false}); await b.drain(); return b.tabs.get(tab.id); }
const title = (b, id) => b.groups.get(b.tabs.get(id).groupId)?.title ?? null;
function groupOrder(b, windowId = 1) {
  const tabs = [...b.tabs.values()].filter(t => t.windowId === windowId && t.groupId >= 0).sort((a, c) => a.index - c.index);
  return [...new Set(tabs.map(t => b.groups.get(t.groupId).title))];
}
const sprint = [{name:'Sprint', domains:['atlassian.net', 'github.com']}];

test('a group rule gathers several sites, including subdomains, into one named group', async () => {
  const b = browser({groupRules:sprint}); await b.drain();
  const jira = await open(b, 'https://acme.atlassian.net/browse/X-1');
  const gh = await open(b, 'https://www.github.com/acme/app');
  const docs = await open(b, 'https://docs.github.com/en');
  assert.equal(title(b, jira.id), 'Sprint');
  assert.equal(b.tabs.get(gh.id).groupId, b.tabs.get(jira.id).groupId);
  assert.equal(b.tabs.get(docs.id).groupId, b.tabs.get(jira.id).groupId);
  assert.deepEqual(groupOrder(b), ['one', 'Sprint', 'two']);
  assert.deepEqual(b.errors, []);
});

test('rules are applied, renamed and removed through the usual reconciliation', async () => {
  const b = browser(); await b.drain();
  const gh = await open(b, 'https://github.com/acme');
  assert.equal(title(b, gh.id), 'github');
  await b.chrome.storage.sync.set({groupRules:[{name:'Code', domains:['github.com', 'two.com']}]}); await b.drain();
  assert.equal(title(b, gh.id), 'Code');
  assert.equal(b.tabs.get(2).groupId, b.tabs.get(gh.id).groupId);
  await b.chrome.storage.sync.set({groupRules:[{name:'Review', domains:['github.com', 'two.com']}]}); await b.drain();
  assert.equal(title(b, gh.id), 'Review');
  await b.chrome.storage.sync.set({groupRules:[]}); await b.drain();
  assert.equal(title(b, gh.id), 'github');
  assert.equal(title(b, 2), 'two');
});

test('a rule keeps its name when a site shares it; exclusions win over rules', async () => {
  const b = browser({groupRules:[{name:'GitHub', domains:['github.com']}], excludedDomains:['two.com']}); await b.drain();
  const io = await open(b, 'https://acme.github.io/');
  const gh = await open(b, 'https://github.com/');
  assert.equal(title(b, gh.id), 'GitHub');
  assert.equal(title(b, io.id), 'github.io');
  assert.equal(b.tabs.get(2).groupId, -1);
});

test('dragging a tab out of a rule group puts it back', async () => {
  const b = browser({groupRules:sprint}); await b.drain();
  const gh = await open(b, 'https://github.com/x');
  const jira = await open(b, 'https://acme.atlassian.net/');
  await b.chrome.tabs.group({tabIds:gh.id, groupId:10}); await b.drain();
  assert.equal(b.tabs.get(gh.id).groupId, b.tabs.get(jira.id).groupId);
  assert.equal(title(b, gh.id), 'Sprint');
  assert.equal(title(b, 1), 'one');
});

test('the page menu lists your groups and adds the current site to one', async () => {
  const b = browser({groupRules:[...sprint, {name:'Reading', domains:['arxiv.org']}], excludedDomains:['one.com']}); await b.drain();
  const created = [];
  b.chrome.contextMenus.removeAll = callback => { created.length = 0; callback(); };
  b.chrome.contextMenus.create = (properties, callback) => { created.push(properties); callback(); };
  b.chrome.runtime.onInstalled.emit({reason:'update'}); await b.drain();
  const children = created.filter(item => item.parentId === 'atg-add-to');
  assert.deepEqual(children.map(item => item.title), ['Sprint', 'Reading', 'Edit groups in Settings…']);
  assert.deepEqual([...created.find(item => item.id === 'atg-add-to').documentUrlPatterns], ['http://*/*', 'https://*/*']);
  // Adding an excluded site moves it out of the exclusions and into the group.
  b.chrome.contextMenus.onClicked.emit({menuItemId:'atg-rule:Reading'}, structuredClone(b.tabs.get(1))); await b.drain();
  assert.deepEqual(b.settings.groupRules[1], {name:'Reading', domains:['arxiv.org', 'one.com']});
  assert.deepEqual(b.settings.excludedDomains, []);
  assert.equal(title(b, 1), 'Reading');
  // A site belongs to one group: adding it elsewhere moves it, and an emptied rule is removed.
  b.chrome.contextMenus.onClicked.emit({menuItemId:'atg-rule:Sprint'}, structuredClone(b.tabs.get(1))); await b.drain();
  assert.deepEqual(b.settings.groupRules, [{name:'Sprint', domains:['atlassian.net', 'github.com', 'one.com']}, {name:'Reading', domains:['arxiv.org']}]);
  assert.equal(title(b, 1), 'Sprint');
  // Rule changes rebuild the menu.
  assert.deepEqual(created.filter(item => item.parentId === 'atg-add-to').map(item => item.title), ['Sprint', 'Reading', 'Edit groups in Settings…']);
  await b.chrome.storage.sync.set({groupRules:[]}); await b.drain();
  assert.deepEqual(created.filter(item => item.parentId === 'atg-add-to').map(item => item.title), ['Create a group in Settings…']);
  // Menu items for pages that are not web pages, or rules that no longer exist, do nothing.
  b.chrome.contextMenus.onClicked.emit({menuItemId:'atg-rule:Gone'}, structuredClone(b.tabs.get(1))); await b.drain();
  b.chrome.contextMenus.onClicked.emit({menuItemId:'atg-exclude'}, structuredClone(b.tabs.get(3))); await b.drain();
  assert.deepEqual(b.settings.groupRules, []);
  assert.deepEqual(b.settings.excludedDomains, []);
  assert.deepEqual(b.errors, []);
});

test('adding a site to a full group is refused with a visible message', async () => {
  const full = Array.from({length:30}, (_, i) => `s${i}.com`);
  const b = browser({groupRules:[{name:'Full', domains:full}]}); await b.drain();
  b.chrome.contextMenus.onClicked.emit({menuItemId:'atg-rule:Full'}, structuredClone(b.tabs.get(1))); await b.drain();
  assert.deepEqual(b.settings.groupRules, [{name:'Full', domains:full}]);
  assert.match(b.session.lastError.message, /"Full" is full/);
  assert.equal(b.groups.get(b.tabs.get(1).groupId).title, 'one');
});

test('stored rules are normalized: unique names, one rule per domain, and sync-size limits', () => {
  const rules = TF.settings({groupRules:[
    {name:'  Work  stuff ', domains:['https://www.github.com/x', 'bad domain', 'github.com']},
    {name:'work stuff', domains:['other.com']},
    {name:'Two', domains:['github.com', 'two.com']},
    {name:'Bad:name', domains:['x.com']}, {name:'', domains:['y.com']}, {name:'Empty', domains:[]}, null]}).groupRules;
  assert.deepEqual(rules, [{name:'Work stuff', domains:['github.com']}, {name:'Two', domains:['two.com']}]);
  const many = Array.from({length:30}, (_, i) => ({name:'Rule ' + i, domains:[`site${i}.com`]}));
  assert.equal(TF.settings({groupRules:many}).groupRules.length, TF.RULE_LIMITS.rules);
  const huge = Array.from({length:20}, (_, i) => ({name:'R' + i, domains:Array.from({length:30}, (_, j) => `a-very-long-domain-name-${i}-${j}.example.com`)}));
  assert.ok(TF.bytes(TF.settings({groupRules:huge}).groupRules) <= TF.RULE_LIMITS.bytes);
  assert.throws(() => TF.parseGroupRules(huge.map(r => `${r.name}: ${r.domains.join(', ')}`).join('\n')), /too long for Chrome sync storage/);
});
