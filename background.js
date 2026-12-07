// TabFolio 4 — classic MV3 worker. No content scripts or page injection.
importScripts("core.js", "automation.js", "activity.js", "recovery.js");
const AUTO_COLLAPSE_ALARM = "tabfolio-auto-collapse";
const SNAPSHOT_ALARM = "tabfolio-snapshot";

async function setupAlarms() {
  const collapseAlarm = await chrome.alarms.get(AUTO_COLLAPSE_ALARM);
  if (collapseAlarm?.periodInMinutes !== 1) await chrome.alarms.create(AUTO_COLLAPSE_ALARM, { periodInMinutes: 1 });
  const settings = await getSettings();
  const existing = await chrome.alarms.get(SNAPSHOT_ALARM);
  if (!settings.snapshotsEnabled) await chrome.alarms.clear(SNAPSHOT_ALARM);
  else if (existing?.periodInMinutes !== settings.snapshotInterval) await chrome.alarms.create(SNAPSHOT_ALARM, { periodInMinutes: settings.snapshotInterval });
}
async function refreshBadge() {
  const settings = await getSettings();
  const count = settings.detectDupes ? TF.duplicates(await chrome.tabs.query({})).reduce((n, set) => n + set.tabs.length - 1, 0) : 0;
  await chrome.action.setBadgeText({ text: count ? String(count) : "" });
  await chrome.action.setBadgeBackgroundColor({ color: "#36644b" });
}
async function getModel() {
  const [tabs, groups, state, settings, session] = await Promise.all([
    chrome.tabs.query({}), chrome.tabGroups.query({}), loadState(), getSettings(), chrome.storage.session.get(["lastError", "restoreInProgress"])]);
  return { tabs: tabs.filter(t => !t.incognito), groups: groups.filter(g => tabs.some(t => !t.incognito && t.groupId === g.id)), state, settings,
    lastError: session.lastError?.id && typeof session.lastError.message === "string" ? session.lastError : null,
    duplicates: settings.detectDupes ? TF.duplicates(tabs) : [], restoring: !!session.restoreInProgress };
}
async function collapseAllGroups(windowId) {
  const groups = await chrome.tabGroups.query({ windowId });
  const active = new Set((await chrome.tabs.query({ active: true, windowId })).map(t => t.groupId));
  const state = await loadState();
  for (const group of groups) {
    if (!active.has(group.id) && !keepsExpanded(state, group)) await chrome.tabGroups.update(group.id, { collapsed: true });
  }
  return { message: "Collapsed idle groups. Active and Keep expanded groups remain open." };
}
// Versions before 4.0 tracked manual ownership. Keep only Keep expanded choices.
async function migrateLegacyState() {
  const { groupPreferences } = await chrome.storage.local.get("groupPreferences");
  if (Array.isArray(groupPreferences)) {
    const state = await loadState();
    for (const preference of groupPreferences) {
      if (preference?.keepExpanded && typeof preference.title === "string" && preference.title.trim()) state.keepExpanded.push(preference.title);
    }
    await saveState(state);
  }
  await chrome.storage.local.remove(["groupPreferences", "manualTabUrls"]);
  await chrome.storage.session.remove("automationState");
  await chrome.storage.sync.remove("sortAlpha");
}
async function handleMessage(message) {
  switch (message.action) {
    case "getModel": return getModel();
    case "saveSettings": {
      const settings = TF.settings({ ...await getSettings(), ...message.patch });
      await chrome.storage.sync.set(settings);
      await setupAlarms();
      await refreshBadge();
      return { settings, message: "Settings saved." };
    }
    case "pause": {
      if (![0, 15, 30, 60].includes(message.minutes)) throw Error("Choose a valid pause duration.");
      const state = await loadState();
      state.pauseUntil = message.minutes ? Date.now() + message.minutes * 60000 : 0;
      await saveState(state);
      await updateGroupActivity();
      if (!message.minutes) void scheduleReconcile();
      return { message: message.minutes ? `Automation paused for ${message.minutes} minutes.` : "Automation resumed." };
    }
    case "keepExpanded": return setKeepExpanded(message.groupId, !!message.keepExpanded);
    case "collapseGroup": {
      const [state, group] = await Promise.all([loadState(), chrome.tabGroups.get(message.groupId)]);
      if (message.collapsed && keepsExpanded(state, group)) throw Error("Turn off Keep expanded first.");
      if (message.collapsed && (await chrome.tabs.query({ groupId: message.groupId })).some(t => t.active)) throw Error("Switch to a different group before collapsing this one.");
      await chrome.tabGroups.update(message.groupId, { collapsed: !!message.collapsed });
      return {};
    }
    case "collapseAll": return collapseAllGroups(message.windowId);
    case "focusTab": {
      const tab = await chrome.tabs.get(message.tabId);
      if (tab.groupId >= 0) await chrome.tabGroups.update(tab.groupId, { collapsed: false });
      await chrome.tabs.update(tab.id, { active: true });
      await chrome.windows.update(tab.windowId, { focused: true });
      await touchGroup(tab.groupId);
      return {};
    }
    case "organizeAllTabs": return organizeAllTabs();
    case "closeDuplicates": return closeDuplicates(message.selection);
    case "getSnapshots": return { snapshots: await readSnapshots(), unreadable: (await readQuarantine()).length, settings: await getSettings(),
      bytes: await chrome.storage.local.getBytesInUse("snapshots"), budget: SNAPSHOT_BUDGET };
    case "getUnreadableSnapshots": return { snapshots: await readQuarantine() };
    case "deleteUnreadableSnapshots": await chrome.storage.local.remove("snapshotQuarantine"); return { message: "Unreadable snapshots deleted." };
    case "captureNow": return captureSnapshot();
    case "restoreSnapshot": return restoreSnapshot(message.snapshotId, message.selection);
    case "deleteSnapshot": return deleteSnapshot(message.snapshotId);
    case "clearSnapshots": await writeSnapshots([]); await chrome.storage.local.remove("snapshotQuarantine"); return { message: "All snapshots deleted." };
    case "importSnapshots": return importSnapshots(message.data);
    case "dismissError": {
      // Dismiss only the notice the user saw, never a newer one.
      const { lastError } = await chrome.storage.session.get("lastError");
      if (!message.id || lastError?.id === message.id) await chrome.storage.session.remove("lastError");
      return {};
    }
    default: throw Error("Unknown TabFolio action.");
  }
}
chrome.runtime.onMessage.addListener((message, sender, respond) => {
  // Accept only our extension pages, not other extensions or website scripts.
  if (sender.id !== chrome.runtime.id || !sender.url?.startsWith(chrome.runtime.getURL(""))) return;
  // Explicit interactions cancel stale idle-collapse decisions.
  if (["pause", "keepExpanded", "collapseGroup", "focusTab", "organizeAllTabs", "restoreSnapshot"].includes(message.action)) _groupActivityRevision++;
  exclusive(() => handleMessage(message)).then(result => respond({ success: true, ...result }))
    .catch(err => respond({ success: false, error: err.message }));
  return true;
});

// Any change that can affect where a tab belongs, or the order of groups,
// reconciles its window. TabFolio's own edits produce events too; the follow-up
// pass finds nothing to change.
const affectsLayout = change => typeof change.url === "string" || change.status === "complete" ||
  change.groupId !== undefined || change.pinned !== undefined;
chrome.tabs.onActivated.addListener(({ tabId }) => updateGroupActivity({ activatedTabId: tabId }));
chrome.tabs.onCreated.addListener(tab => scheduleReconcile([tab.windowId]));
chrome.tabs.onUpdated.addListener((tabId, change, tab) => {
  if (typeof change.url === "string") reportedUrls.set(tabId, change.url);
  if (tab.active && change.groupId !== undefined) void updateGroupActivity({ touchedGroupId: tab.groupId });
  if (affectsLayout(change)) return scheduleReconcile([tab.windowId]);
});
chrome.tabs.onAttached?.addListener((tabId, { newWindowId }) => scheduleReconcile([newWindowId]));
chrome.tabs.onRemoved.addListener(tabId => {
  reportedUrls.delete(tabId);
  return eventTask(refreshBadge);
});
chrome.tabGroups.onUpdated.addListener(group => {
  if (!group.collapsed) void touchGroup(group.id);
  return scheduleReconcile([group.windowId]);
});
chrome.tabGroups.onMoved.addListener(group => scheduleReconcile([group.windowId]));
chrome.alarms.onAlarm.addListener(alarm => eventTask(async () => {
  if (alarm.name === AUTO_COLLAPSE_ALARM) {
    await autoCollapseIdleGroups();
    // Backstop for missed events, expired pauses and drags that outlasted retries.
    void scheduleReconcile();
  }
  if (alarm.name === SNAPSHOT_ALARM) await captureSnapshot({ automatic: true });
}));
chrome.commands.onCommand.addListener((command, tab) => {
  if (command === "open-tabfolio" && tab?.windowId != null) return chrome.sidePanel.open({ windowId: tab.windowId });
  if (command === "collapse-all-groups") return eventTask(async () => collapseAllGroups((await chrome.windows.getLastFocused()).id));
});
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (!tab) return;
  if (info.menuItemId === "atg-panel") return chrome.sidePanel.open({ windowId: tab.windowId });
  if (info.menuItemId === "atg-rules-setup") return chrome.runtime.openOptionsPage();
  return eventTask(async () => {
    if (info.menuItemId === "atg-collapse-all") return collapseAllGroups(tab.windowId);
    const host = TF.parseDomain(tab.url ?? "");
    if (!TF.httpUrl(tab.url) || !host) return;
    // Saving a setting reconciles every window, which regroups the site.
    const settings = await getSettings();
    if (info.menuItemId === "atg-exclude") {
      await chrome.storage.sync.set({ excludedDomains: [...new Set([...settings.excludedDomains, host])] });
    }
    if (typeof info.menuItemId === "string" && info.menuItemId.startsWith(RULE_MENU_PREFIX)) {
      const name = info.menuItemId.slice(RULE_MENU_PREFIX.length);
      if (!settings.groupRules.some(rule => rule.name === name)) return;
      const patch = addSiteToRule(settings, host, name);
      // Never save more than the limits; normalization would silently drop the site.
      const saved = TF.settings({ ...settings, ...patch }).groupRules.find(rule => rule.name === name);
      if (!saved?.domains.includes(host)) throw Error(`"${name}" is full. Remove a site from it in Settings first.`);
      await chrome.storage.sync.set(patch);
    }
  });
});
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "sync") return;
  void scheduleReconcile();
  return eventTask(async () => {
    await setupAlarms();
    await refreshBadge();
    if (changes.groupRules) await setupContextMenus();
  });
});
const RULE_MENU_PREFIX = "atg-rule:";
// Moves a site into one group rule: a domain belongs to one rule only, and a
// site the user explicitly groups is no longer excluded.
function addSiteToRule(settings, host, name) {
  const groupRules = settings.groupRules.map(rule => ({ ...rule, domains: rule.domains.filter(d => d !== host) }))
    .map(rule => rule.name === name ? { ...rule, domains: [...rule.domains, host] } : rule).filter(rule => rule.domains.length);
  return { groupRules, excludedDomains: settings.excludedDomains.filter(d => d !== host) };
}
// Context menus persist across restarts and are rebuilt on install and when
// group rules change. Always run inside eventTask so rebuilds never interleave.
async function setupContextMenus() {
  // These APIs only gained Promise support in Chrome 123. Use callbacks to
  // preserve ordering on our Chrome 116 baseline and avoid duplicate menu IDs.
  const call = (fn, ...args) => new Promise((resolve, reject) => fn(...args, () => {
    const error = chrome.runtime.lastError;
    if (error) reject(Error(error.message)); else resolve();
  }));
  const create = properties => call(chrome.contextMenus.create.bind(chrome.contextMenus), { contexts: ["page"], ...properties });
  await call(chrome.contextMenus.removeAll.bind(chrome.contextMenus));
  await create({ id: "atg-root", title: "TabFolio" });
  const web = ["http://*/*", "https://*/*"];
  for (const [id, title, documentUrlPatterns] of [["atg-panel", "Open tab panel"], ["atg-add-to", "Add this site to", web],
    ["atg-exclude", "Exclude this domain", web], ["atg-collapse-all", "Collapse idle groups"]]) {
    await create({ id, title, parentId: "atg-root", ...(documentUrlPatterns && { documentUrlPatterns }) });
  }
  const { groupRules } = await getSettings();
  for (const rule of groupRules) await create({ id: RULE_MENU_PREFIX + rule.name, title: rule.name, parentId: "atg-add-to" });
  await create({ id: "atg-rules-setup", title: groupRules.length ? "Edit groups in Settings…" : "Create a group in Settings…", parentId: "atg-add-to" });
}
chrome.runtime.onInstalled.addListener(details => eventTask(async () => {
  await setupContextMenus();
  await migrateLegacyState();
  await setupAlarms();
  await updateGroupActivity();
  // Install, extension update and Chrome update follow the saved settings:
  // nothing moves while automatic grouping is off or paused.
  await reconcileWindows();
  await refreshBadge();
  if (details.reason === "install") await captureSnapshot({ automatic: true });
}));
chrome.runtime.onStartup.addListener(() => eventTask(async () => {
  await setupAlarms();
  // Group IDs are only meaningful within a browser session. A reused ID must
  // not inherit another group's expired timer from the previous session.
  await chrome.storage.local.set({ groupActivity: {}, groupActiveIds: [] });
  await updateGroupActivity();
  await reconcileWindows();
}));
// Runs on every worker start. Chrome can clear alarms across browser restarts,
// and events may have been missed while the worker was stopped.
eventTask(async () => {
  const { restoreInProgress } = await chrome.storage.session.get("restoreInProgress");
  if (restoreInProgress) {
    await chrome.storage.session.set({ restoreInProgress: false, restoreWindowIds: [] });
    await reportError("The previous restore was interrupted. Opened tabs were kept; inspect the new windows before retrying.");
  }
  await setupAlarms();
  await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  await reconcileWindows();
  await refreshBadge();
});
