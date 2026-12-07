// TabFolio owns the layout of every normal window: each site has one group per
// window, named after the site (or after the user's group rule that lists it),
// and groups are kept in A–Z order. Changes made
// by hand are never tracked or protected. Any change schedules a reconciliation,
// which is idempotent: a window that already matches the rules is left untouched.
let operationQueue = Promise.resolve();
let restoring = false;
let reconcileQueued = false;
let reconcileEverything = false;
const dirtyWindows = new Set();
const DRAG_RETRY_MS = 500;
const DRAG_RETRY_LIMIT = 120;
let dragRetries = 0;
let dragRetryTimer = null;
// Windows waiting for the pending drag retry. Every window that hits a drag
// joins it, so none is left for the once-a-minute check.
const dragRetryWindows = new Set();

function exclusive(fn) {
  const next = operationQueue.then(fn);
  operationQueue = next.catch(() => {});
  return next;
}
// Background failures nobody is watching are kept as one notice until the user
// dismisses it. Each notice has its own ID so a page shows it once, and a later
// success never clears an unrelated notice.
function reportError(message) {
  return chrome.storage.session.set({ lastError: { id: TF.id(), message } }).catch(() => {});
}
function eventTask(fn) {
  return exclusive(fn).catch(async err => {
    console.warn("[TabFolio]", err);
    await reportError(err.message);
  });
}
async function getSettings() { return TF.settings(await chrome.storage.sync.get(TF.defaults)); }

// The only durable automation state: a timed pause and the names of groups
// that should never auto-collapse. Site group names are stable across browser
// restarts, unlike Chrome's group IDs.
async function loadState() {
  const { pauseUntil = 0, keepExpanded = [] } = await chrome.storage.local.get(["pauseUntil", "keepExpanded"]);
  return { pauseUntil: Number(pauseUntil) || 0,
    keepExpanded: Array.isArray(keepExpanded) ? keepExpanded.filter(title => typeof title === "string" && title) : [] };
}
async function saveState(state) {
  await chrome.storage.local.set({ pauseUntil: state.pauseUntil, keepExpanded: [...new Set(state.keepExpanded)].slice(0, 500) });
}
const isPaused = state => state.pauseUntil > Date.now();
const keepsExpanded = (state, group) => !!group?.title && state.keepExpanded.includes(group.title);
// Chrome can keep a stale pendingUrl after reporting a newly edited address.
// Once Chrome has reported a tab's current URL, or the load is complete, trust it.
const reportedUrls = new Map();
const tabUrl = tab => tab.status === "complete" || (tab.url && reportedUrls.get(tab.id) === tab.url) ? tab.url : tab.pendingUrl || tab.url;
const titleOrder = new Intl.Collator(undefined, { sensitivity: "base", numeric: true });
const compareTitles = (a, b) => Number(!a.trim()) - Number(!b.trim()) || titleOrder.compare(a.trim(), b.trim());
// Chrome refuses tab edits while the user is dragging; retry once the drag ends.
const isDragError = err => /dragging/i.test(err?.message || "");
// A tab or group closed between reading and editing the window. The close
// event schedules another pass, so this is not a failure.
const isGoneError = err => /no (tab|group|window) with id|not found/i.test(err?.message || "");

function scheduleReconcile(windowIds = null) {
  if (restoring) return Promise.resolve();
  if (windowIds === null) reconcileEverything = true;
  else for (const id of [].concat(windowIds)) if (Number.isInteger(id) && id >= 0) dirtyWindows.add(id);
  // Bursts of events collapse into one queued pass that reads the latest state.
  if (reconcileQueued) return Promise.resolve();
  reconcileQueued = true;
  return eventTask(async () => {
    reconcileQueued = false;
    const scope = reconcileEverything ? null : new Set(dirtyWindows);
    reconcileEverything = false;
    dirtyWindows.clear();
    if (scope?.size === 0) return;
    const result = await reconcileWindows(scope);
    if (result.failures.length) console.warn("[TabFolio] organization incomplete:", result.failures.join("; "));
    await refreshBadge();
  });
}
function retryAfterDrag(windowIds) {
  if (dragRetries >= DRAG_RETRY_LIMIT) return;
  for (const id of windowIds) dragRetryWindows.add(id);
  if (dragRetryTimer) return;
  dragRetries++;
  dragRetryTimer = setTimeout(() => {
    dragRetryTimer = null;
    const pending = [...dragRetryWindows];
    dragRetryWindows.clear();
    void scheduleReconcile(pending);
  }, DRAG_RETRY_MS);
}

// Decide, without editing anything, where every tab in one window belongs.
function planWindow(tabs, groups, settings) {
  const sites = new Map(), ungroup = [];
  let checked = 0;
  for (const tab of tabs) {
    if (tab.pinned || tab.incognito) continue;
    checked++;
    const route = TF.route(tabUrl(tab), settings);
    if (!route) { if (tab.groupId >= 0) ungroup.push(tab.id); continue; }
    if (!sites.has(route.key)) sites.set(route.key, { route, tabs: [], target: null });
    sites.get(route.key).tabs.push(tab);
  }
  // Compact labels ("github"), unless two sites in this window share one; then
  // both use their full domains ("github.com", "github.io"). A group rule always
  // keeps the name the user gave it; a site sharing that name uses its domain.
  const labels = new Map();
  const label = route => route.title.toLowerCase();
  for (const { route } of sites.values()) labels.set(label(route), (labels.get(label(route)) || 0) + 1);
  for (const site of sites.values()) site.title = !site.route.rule && labels.get(label(site.route)) > 1 ? site.route.key : site.route.title;
  const position = new Map(groups.map(g => [g.id, Math.min(...tabs.filter(t => t.groupId === g.id).map(t => t.index))]));
  const members = (site, group) => site.tabs.filter(t => t.groupId === group.id).length;
  const claimed = new Set();
  const best = (site, candidates) => candidates.filter(g => !claimed.has(g.id))
    .sort((a, b) => members(site, b) - members(site, a) || position.get(a.id) - position.get(b.id))[0] || null;
  // Reuse a group already carrying the site's name, then one carrying its full
  // domain from an earlier label collision. Otherwise adopt the group holding
  // most of the site's tabs and rename it, keeping its color and state.
  for (const name of [site => site.title, site => site.route.key]) {
    for (const site of [...sites.values()].filter(s => !s.target)) {
      site.target = best(site, groups.filter(g => g.title === name(site)));
      if (site.target) claimed.add(site.target.id);
    }
  }
  for (const site of [...sites.values()].filter(s => !s.target).sort((a, b) => b.tabs.length - a.tabs.length)) {
    site.target = best(site, groups.filter(g => members(site, g) > 0));
    if (site.target) claimed.add(site.target.id);
  }
  return { checked, ungroup, sites: [...sites.values()] };
}

async function reconcileWindow(windowId, settings, result) {
  const run = async fn => {
    try { await fn(); return true; }
    catch (err) {
      if (isDragError(err)) { result.dragging = true; if (!result.draggedWindows.includes(windowId)) result.draggedWindows.push(windowId); }
      else if (!isGoneError(err)) result.failures.push(err.message);
      return false;
    }
  };
  const [tabs, groups] = await Promise.all([chrome.tabs.query({ windowId }), chrome.tabGroups.query({ windowId })]);
  tabs.sort((a, b) => a.index - b.index);
  const plan = planWindow(tabs, groups, settings);
  result.checkedTabs += plan.checked;
  if (plan.ungroup.length && await run(() => chrome.tabs.ungroup(plan.ungroup))) result.ungroupedTabs += plan.ungroup.length;
  for (const site of plan.sites) {
    const outside = site.tabs.filter(t => t.groupId !== site.target?.id).map(t => t.id);
    let id = site.target?.id;
    if (id == null) {
      // Name a new group in a second step. If that fails, the unnamed group
      // holds the site's tabs and the next pass adopts and renames it.
      if (!await run(async () => { id = await chrome.tabs.group({ tabIds: outside, createProperties: { windowId } }); })) continue;
      result.createdGroups++;
      result.movedTabs += outside.length;
      await run(() => chrome.tabGroups.update(id, { title: site.title, color: site.route.color }));
    } else {
      if (outside.length && await run(() => chrome.tabs.group({ tabIds: outside, groupId: id }))) result.movedTabs += outside.length;
      if (site.target.title !== site.title && await run(() => chrome.tabGroups.update(id, { title: site.title }))) result.renamedGroups++;
      if (outside.length && site.target.collapsed) await run(() => chrome.tabGroups.update(id, { collapsed: false }));
    }
    if (outside.length) await touchGroup(id);
  }
  if (await sortWindowGroups(windowId, run)) result.sortedWindows++;
}

// Native group moves keep each group's tab order, active tab and collapse state.
async function sortWindowGroups(windowId, run) {
  const [groups, tabs] = await Promise.all([chrome.tabGroups.query({ windowId }), chrome.tabs.query({ windowId })]);
  const start = group => Math.min(...tabs.filter(t => t.groupId === group.id).map(t => t.index));
  const current = groups.filter(g => Number.isFinite(start(g))).sort((a, b) => start(a) - start(b));
  const sorted = [...current].sort((a, b) => compareTitles(a.title || "", b.title || ""));
  if (current.every((g, i) => g.id === sorted[i].id)) return false;
  for (const group of sorted) if (!await run(() => chrome.tabGroups.move(group.id, { index: -1 }))) return false;
  return true;
}

// windowIds: a Set of window IDs, or null for every normal window. Without
// force, nothing changes while automatic grouping is off or paused.
async function reconcileWindows(windowIds = null, { force = false } = {}) {
  const [settings, state] = await Promise.all([getSettings(), loadState()]);
  const result = { checkedTabs: 0, movedTabs: 0, ungroupedTabs: 0, createdGroups: 0, renamedGroups: 0, sortedWindows: 0,
    failures: [], dragging: false, draggedWindows: [] };
  if (restoring || (!force && (!settings.autoGroup || isPaused(state)))) return result;
  const windows = (await chrome.windows.getAll({ populate: false, windowTypes: ["normal"] }))
    .filter(win => !win.incognito && win.type === "normal" && (!windowIds || windowIds.has(win.id)));
  for (const win of windows) await reconcileWindow(win.id, settings, result);
  if (result.dragging) retryAfterDrag(result.draggedWindows);
  else dragRetries = 0;
  return result;
}

async function organizeAllTabs() {
  if (restoring || (await chrome.storage.session.get("restoreInProgress")).restoreInProgress) {
    throw Error("Wait for snapshot restoration to finish before organizing tabs.");
  }
  // The explicit command runs even while automatic grouping is off or paused.
  const result = await reconcileWindows(null, { force: true });
  await refreshBadge();
  const changes = [
    result.movedTabs && `moved ${result.movedTabs} tab(s)`,
    result.createdGroups && `created ${result.createdGroups} group(s)`,
    result.renamedGroups && `renamed ${result.renamedGroups} group(s)`,
    result.ungroupedTabs && `ungrouped ${result.ungroupedTabs} tab(s)`,
    result.sortedWindows && `sorted groups A–Z in ${result.sortedWindows} window(s)`].filter(Boolean);
  result.partial = result.dragging || result.failures.length > 0;
  result.message = `Checked ${result.checkedTabs} tab(s) across all windows. ` +
    (changes.length ? `${changes.join(", ").replace(/^./, c => c.toUpperCase())}.` : "Everything is already organized.") +
    (result.dragging ? " A tab was being dragged; TabFolio will finish when you let go." : "") +
    (result.failures.length ? ` ${result.failures.length} failure(s): ${result.failures.join("; ")}` : "");
  // The panel shows this result directly; it is not a stored notice.
  return result;
}

async function setKeepExpanded(groupId, keep) {
  const group = await chrome.tabGroups.get(groupId);
  if (!group.title?.trim()) throw Error("Only named groups can stay expanded.");
  const state = await loadState();
  state.keepExpanded = state.keepExpanded.filter(title => title !== group.title);
  if (keep) {
    state.keepExpanded.push(group.title);
    await chrome.tabGroups.update(groupId, { collapsed: false });
  }
  await saveState(state);
  await touchGroup(groupId);
  return { message: keep ? "This group will stay expanded." : "This group can collapse after the idle delay." };
}

async function closeDuplicates(selection) {
  if (!Array.isArray(selection) || !selection.length) throw Error("Choose duplicate tabs to close first.");
  const all = await chrome.tabs.query({});
  const selected = new Set(selection.map(item => item.id));
  if (selected.size !== selection.length) throw Error("Invalid duplicate selection.");
  for (const item of selection) {
    const tab = all.find(t => t.id === item.id);
    if (!tab || !TF.duplicateKey(item.url) || TF.duplicateKey(tab.pendingUrl || tab.url) !== TF.duplicateKey(item.url)) throw Error("A selected tab changed. Review the duplicates again.");
    if (tab.pinned || tab.active || tab.audible || tab.incognito) throw Error("Active, pinned, audible and private tabs are protected.");
    if (!all.some(t => !selected.has(t.id) && !t.incognito && TF.duplicateKey(t.pendingUrl || t.url) === TF.duplicateKey(item.url))) throw Error("Keep at least one copy of every URL.");
  }
  // Recheck each URL immediately before closing; tab navigation may occur while
  // a review screen is open. No tab is selected for deletion automatically.
  let closed = 0;
  for (const item of selection) {
    const live = await chrome.tabs.get(item.id).catch(() => null);
    const copies = await chrome.tabs.query({});
    if (!live || live.active || live.pinned || live.audible || live.incognito || TF.duplicateKey(live.pendingUrl || live.url) !== TF.duplicateKey(item.url) ||
      !copies.some(t => !selected.has(t.id) && !t.incognito && TF.duplicateKey(t.pendingUrl || t.url) === TF.duplicateKey(item.url))) continue;
    try { await chrome.tabs.remove(item.id); closed++; } catch { /* report actual count */ }
  }
  return { message: `Closed ${closed} of ${selection.length} selected tabs.`, closed };
}
