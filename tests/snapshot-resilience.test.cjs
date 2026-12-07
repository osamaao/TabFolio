const assert = require('node:assert/strict');
const {test} = require('node:test');
const TF = require('../core.js');
const {browser} = require('./browser.cjs');

// Some apps keep their whole state in the URL (CyberChef, TypeScript playground).
const longUrl = 'https://gchq.github.io/CyberChef/#input=' + 'A'.repeat(40000);
const tab = (id, index, url, extra = {}) => ({ id, windowId: 1, groupId: -1, active: false, pinned: false, index, url, title: 'T' + id, ...extra });

test('one tab with an oversized URL is left out instead of failing every snapshot', async () => {
  const b = browser(); await b.drain();
  b.tabs.set(99, tab(99, 3, longUrl));
  const manual = await b.request('captureNow');
  assert.equal(manual.omitted, 1);
  assert.match(manual.message, /Snapshot saved\. 1 tab\(s\) left out/);
  b.chrome.alarms.onAlarm.emit({ name: 'tabfolio-snapshot' }); await b.drain();
  assert.equal(b.local.snapshots.length, 2);
  const saved = b.local.snapshots[0].windows[0];
  assert.deepEqual(saved.tabs.map(t => t.url), ['https://one.com/', 'https://two.com/', 'chrome://newtab/']);
  assert.equal(b.session.lastError, undefined);
});

test('leaving out tabs keeps the saved layout valid and restorable', async () => {
  const b = browser(); await b.drain();
  // An oversized tab in the middle of group 10 and an active oversized tab.
  b.tabs.get(2).index = 3; b.tabs.get(3).index = 4;
  b.tabs.set(98, tab(98, 1, longUrl, { groupId: 10 }));
  b.tabs.set(97, tab(97, 2, 'https://one.com/b', { groupId: 10 }));
  b.tabs.get(1).active = false; b.tabs.get(98).active = true;
  await b.request('captureNow');
  const [snapshot] = b.local.snapshots;
  assert.doesNotThrow(() => TF.normalizeSnapshot(snapshot));
  assert.deepEqual(snapshot.windows[0].tabs.filter(t => t.groupKey === '10').map(t => t.url), ['https://one.com/', 'https://one.com/b']);
  const result = await b.request('restoreSnapshot', { snapshotId: snapshot.id });
  assert.equal(result.restored, 3); // chrome://newtab is listed as skipped
  assert.equal(result.skipped, 1);
});

test('capturing with no open windows is skipped quietly, not reported as an error', async () => {
  const b = browser(); await b.drain();
  b.windows.clear(); b.tabs.clear(); b.groups.clear();
  const manual = await b.request('captureNow');
  assert.equal(manual.skipped, true);
  assert.match(manual.message, /no open windows/);
  b.chrome.alarms.onAlarm.emit({ name: 'tabfolio-snapshot' }); await b.drain();
  assert.equal(b.session.lastError, undefined);
  assert.equal(b.local.snapshots, undefined);
});

test('a legacy snapshot with an empty tab URL is read without that tab', async () => {
  const b = browser(); await b.drain();
  // TabFolio 2 saved `url: t.url ?? ""` for tabs that had not committed yet.
  b.local.snapshots = [{ name: 'tabfolio-snapshot-old', timestamp: 1, groups: [{ title: 'work', color: 'blue', collapsed: false, windowId: 1,
    tabs: [{ url: '', title: 'loading' }, { url: 'https://a.com/', title: 'A' }] }] }];
  const { snapshots, unreadable } = await b.request('getSnapshots');
  assert.equal(unreadable, 0);
  assert.deepEqual(snapshots[0].windows[0].tabs.map(t => t.url), ['https://a.com/']);
  await b.request('captureNow');
  assert.equal(b.local.snapshots.length, 2);
});

test('an unreadable saved snapshot is set aside and no longer blocks viewing, capture, delete or restore', async () => {
  const b = browser(); await b.drain();
  const broken = { version: 7, id: 'future', windows: [] };
  const good = { version: 2, id: 'good', timestamp: 5, name: '', windows: [{ groups: [], tabs: [{ url: 'https://ok.com/' }] }] };
  b.local.snapshots = [broken, good];
  const view = await b.request('getSnapshots');
  assert.deepEqual(view.snapshots.map(s => s.id), ['good']);
  assert.equal(view.unreadable, 1);
  assert.deepEqual(b.local.snapshotQuarantine, [broken]);
  assert.deepEqual((await b.request('getUnreadableSnapshots')).snapshots, [broken]);
  await b.request('captureNow');
  assert.equal(b.local.snapshots.length, 2);
  await b.request('restoreSnapshot', { snapshotId: 'good' });
  await b.request('deleteSnapshot', { snapshotId: 'good' });
  assert.equal(b.local.snapshots.length, 1);
  assert.deepEqual(b.local.snapshotQuarantine, [broken], 'set-aside data is never deleted implicitly');
  await b.request('deleteUnreadableSnapshots');
  assert.equal(b.local.snapshotQuarantine, undefined);
});

test('Delete all snapshots also removes set-aside snapshots', async () => {
  const b = browser(); await b.drain();
  b.local.snapshotQuarantine = [{ broken: true }];
  await b.request('captureNow');
  await b.request('clearSnapshots');
  assert.deepEqual(b.local.snapshots, []);
  assert.equal(b.local.snapshotQuarantine, undefined);
});

test('imports stay strict: files with an oversized URL are still rejected whole', () => {
  const file = { format: 'tabfolio', version: 2, snapshots: [{ version: 2, id: 'x', timestamp: 1, windows: [{ groups: [], tabs: [{ url: 'https://ok.com/' }, { url: longUrl }] }] }] };
  assert.throws(() => TF.parseImport(file), /Invalid tab URL/);
});

test('lenient reading caps tab count and keeps one active tab per window', () => {
  const tabs = Array.from({ length: 5003 }, (_, i) => ({ url: `https://s${i}.com/`, active: i < 2 }));
  const snapshot = TF.normalizeSnapshot({ version: 2, id: 'big', timestamp: 1, windows: [{ groups: [], tabs }] }, { lenient: true });
  assert.equal(snapshot.windows[0].tabs.length, 5000);
  assert.deepEqual(snapshot.windows[0].tabs.filter(t => t.active).map(t => t.url), ['https://s0.com/']);
  assert.throws(() => TF.normalizeSnapshot({ version: 2, id: 'big', timestamp: 1, windows: [{ groups: [], tabs }] }), /at most 5,000/);
});
