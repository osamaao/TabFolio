/* Shared, dependency-free helpers for the worker and extension pages. */
var TF = (() => {
  const defaults = Object.freeze({ autoGroup: true, detectDupes: true,
    excludedDomains: [], platformDomains: [], groupRules: [], autoCollapse: true, autoCollapseDelay: 10,
    snapshotsEnabled: true, snapshotInterval: 60, snapshotMax: 50 });
  const colors = ["grey", "blue", "red", "yellow", "green", "pink", "purple", "cyan", "orange"];
  const platforms = ["google.com", "microsoft.com", "office.com", "live.com", "atlassian.net",
    "atlassian.com", "apple.com", "adobe.com", "youtube.com", "github.com", "notion.so",
    "figma.com", "shopify.com", "salesforce.com"];
  const cc = new Set(["co", "com", "net", "org", "gov", "edu", "ac", "or", "ne", "ltd", "plc", "me", "in", "nhs", "sch", "mil", "int"]);
  // Group rules live in one chrome.storage.sync item, which Chrome caps at 8 KB.
  const RULE_LIMITS = Object.freeze({ rules: 20, domains: 30, name: 40, bytes: 7000 });
  const MAX_URL = 32768, MAX_TABS = 5000, MAX_WINDOWS = 100;
  const hashColor = text => colors[[...text].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) % colors.length];
  const matchesDomain = (host, d) => host === d || host.endsWith("." + d);
  const httpUrl = (raw) => { try { const u = new URL(raw); return ["http:", "https:"].includes(u.protocol) ? u : null; } catch { return null; } };
  function domain(host) {
    const parts = host.split(".");
    if (host.includes(":") || /^\d+(\.\d+){3}$/.test(host) || parts.length < 3) return host;
    return parts.slice(parts.at(-1).length === 2 && cc.has(parts.at(-2)) ? -3 : -2).join(".");
  }
  function route(raw, settings = defaults) {
    const u = httpUrl(raw);
    if (!u) return null;
    const host = u.hostname.replace(/^www\./, "");
    if (settings.excludedDomains.some(d => matchesDomain(host, d))) return null;
    // A rule gathers several sites into one named group. The first matching rule wins.
    const rule = (settings.groupRules || []).find(r => r.domains.some(d => matchesDomain(host, d)));
    if (rule) return { key: "rule:" + rule.name.toLowerCase(), title: rule.name, color: hashColor(rule.name), rule: true };
    const base = domain(host);
    const platform = [...platforms, ...settings.platformDomains].includes(base);
    const key = platform ? host : base;
    const title = platform && host !== base ? host.slice(0, -(base.length + 1))
      : base.includes(":") || /^\d+(\.\d+){3}$/.test(base) ? base : base.split(".")[0];
    return { key, title, color: hashColor(base) };
  }
  // Exact parsed URLs only. Queries, their order, fragments, protocols and paths
  // may all change application state; don't discard any for destructive actions.
  function duplicateKey(raw) { return httpUrl(raw)?.href ?? null; }
  function duplicates(tabs) {
    const buckets = new Map();
    for (const tab of tabs) {
      const key = duplicateKey(tab.pendingUrl || tab.url);
      if (!key || tab.incognito) continue;
      if (!buckets.has(key)) buckets.set(key, []);
      buckets.get(key).push(tab);
    }
    return [...buckets].filter(([, entries]) => entries.length > 1).map(([url, entries]) => ({ url, tabs: entries }));
  }
  function settings(input = {}) {
    const result = { ...defaults };
    for (const key of ["autoGroup", "detectDupes", "autoCollapse", "snapshotsEnabled"]) {
      if (typeof input[key] === "boolean") result[key] = input[key];
    }
    for (const [key, max] of [["autoCollapseDelay", 60], ["snapshotInterval", 1440], ["snapshotMax", 200]]) {
      const n = Number(input[key]);
      if (Number.isFinite(n) && n >= 1) result[key] = Math.min(max, Math.floor(n));
    }
    for (const key of ["excludedDomains", "platformDomains"]) {
      if (Array.isArray(input[key])) result[key] = [...new Set(input[key].map(parseDomain).filter(Boolean))].slice(0, 100);
    }
    if (Array.isArray(input.groupRules)) result.groupRules = groupRules(input.groupRules);
    return result;
  }
  // Rule names are unique, ignoring case; a domain belongs to the first rule that lists it.
  function groupRules(input) {
    const names = new Set(), domains = new Set(), rules = [];
    for (const raw of input) {
      const name = ruleName(raw?.name);
      if (!name || names.has(name.toLowerCase()) || !Array.isArray(raw.domains)) continue;
      const list = [...new Set(raw.domains.map(parseDomain).filter(d => d && !domains.has(d)))].slice(0, RULE_LIMITS.domains);
      if (!list.length) continue;
      const next = [...rules, { name, domains: list }];
      if (rules.length >= RULE_LIMITS.rules || bytes(next) > RULE_LIMITS.bytes) break;
      names.add(name.toLowerCase()); list.forEach(d => domains.add(d)); rules.push({ name, domains: list });
    }
    return rules;
  }
  function ruleName(raw) {
    if (typeof raw !== "string") return null;
    const name = raw.trim().replace(/\s+/g, " ");
    return name && name.length <= RULE_LIMITS.name && !name.includes(":") ? name : null;
  }
  // "Name: domain, domain" per line. Throws with the offending line so the page can say what to fix.
  function parseGroupRules(text) {
    const rules = [];
    for (const [i, line] of String(text).split("\n").entries()) {
      if (!line.trim()) continue;
      const at = line.indexOf(":");
      const name = at > 0 ? ruleName(line.slice(0, at)) : null;
      const list = at > 0 ? line.slice(at + 1).split(",").map(s => s.trim()).filter(Boolean) : [];
      if (!name) throw Error(`Line ${i + 1}: start with a group name (up to ${RULE_LIMITS.name} characters) followed by a colon.`);
      if (!list.length || list.some(d => !parseDomain(d))) throw Error(`Line ${i + 1}: list valid domains after the colon, separated by commas.`);
      if (list.length > RULE_LIMITS.domains) throw Error(`Line ${i + 1}: a group can list up to ${RULE_LIMITS.domains} domains.`);
      if (rules.some(r => r.name.toLowerCase() === name.toLowerCase())) throw Error(`Line ${i + 1}: "${name}" is already used by another group.`);
      const domains = [...new Set(list.map(parseDomain))];
      const taken = domains.find(d => rules.some(r => r.domains.includes(d)));
      if (taken) throw Error(`Line ${i + 1}: ${taken} is already in "${rules.find(r => r.domains.includes(taken)).name}".`);
      rules.push({ name, domains });
    }
    if (rules.length > RULE_LIMITS.rules) throw Error(`Create up to ${RULE_LIMITS.rules} groups.`);
    if (bytes(rules) > RULE_LIMITS.bytes) throw Error("These groups are too long for Chrome sync storage. Remove some domains.");
    return rules;
  }
  function parseDomain(raw) {
    if (typeof raw !== "string" || /\s/.test(raw.trim()) || !raw.trim()) return null;
    const u = httpUrl(raw.includes("://") ? raw.trim() : "https://" + raw.trim());
    return u && !u.username && !u.password ? u.hostname.replace(/^www\./, "") : null;
  }
  const bytes = (value) => new TextEncoder().encode(JSON.stringify(value)).length;
  const id = () => crypto.randomUUID();
  // Strict by default, for imported files. With lenient, used for TabFolio's own
  // saved and live data, a tab that breaks a limit is left out instead of
  // rejecting the whole snapshot. Dropping tabs keeps pinned-first order and
  // group contiguity intact, so the remaining layout is still valid.
  function normalizeSnapshot(raw, { lenient = false } = {}) {
    if (!raw || typeof raw !== "object") throw Error("Invalid snapshot.");
    if (raw.version != null && raw.version !== 2) throw Error("Unsupported snapshot version.");
    let windows = raw.windows;
    // Legacy snapshots contain groups only. Recover their original window boundaries.
    if (!windows && Array.isArray(raw.groups) && raw.version == null) {
      const map = new Map();
      for (const [i, group] of raw.groups.entries()) {
        if (!group || !Array.isArray(group.tabs)) { if (lenient) continue; throw Error("Invalid legacy group."); }
        const key = String(group.windowId ?? 0);
        if (!map.has(key)) map.set(key, { groups: [], tabs: [] });
        const win = map.get(key);
        const groupKey = "legacy-" + i;
        win.groups.push({ ...group, key: groupKey });
        win.tabs.push(...group.tabs.map(tab => ({ ...tab, groupKey, pinned: false, active: false })));
      }
      windows = [...map.values()];
    }
    if (lenient && Array.isArray(windows)) windows = windows.slice(0, MAX_WINDOWS);
    if (!Array.isArray(windows) || !windows.length || windows.length > MAX_WINDOWS) throw Error("Snapshot must contain 1–100 windows.");
    let tabCount = 0;
    const validUrl = url => { try { new URL(url); return true; } catch { return false; } };
    const clean = windows.map(win => {
      if (!win || !Array.isArray(win.groups) || !Array.isArray(win.tabs)) throw Error("Invalid window layout.");
      const keys = new Set();
      const groups = win.groups.map(g => {
        if (!g || typeof g.key !== "string" || !g.key || g.key.length > 100 || keys.has(g.key)) throw Error("Invalid or duplicate group key.");
        keys.add(g.key);
        return { key: g.key, title: String(g.title ?? "").slice(0, 200), color: colors.includes(g.color) ? g.color : "grey", collapsed: !!g.collapsed, keepExpanded: !!g.keepExpanded };
      });
      const kept = lenient ? win.tabs.filter(t => t && typeof t.url === "string" && t.url.length <= MAX_URL && validUrl(t.url) &&
        (t.groupKey == null || keys.has(t.groupKey))) : win.tabs;
      const tabs = [];
      for (const t of kept) {
        if (!t || typeof t.url !== "string" || t.url.length > MAX_URL || !validUrl(t.url)) throw Error("Invalid tab URL.");
        const groupKey = t.groupKey == null ? null : t.groupKey;
        if (groupKey !== null && !keys.has(groupKey)) throw Error("A tab references a missing group.");
        if (t.pinned && groupKey !== null) throw Error("Pinned tabs cannot belong to groups.");
        if (tabCount + 1 > MAX_TABS) { if (lenient) break; throw Error("A snapshot can contain at most 5,000 tabs."); }
        tabCount++;
        tabs.push({ url: t.url, title: String(t.title ?? "").slice(0, 1000), pinned: !!t.pinned, active: !!t.active, groupKey });
      }
      // Chrome requires pinned tabs first and group members to be contiguous.
      let unpinned = false;
      const finished = new Set(); let previous = null;
      for (const tab of tabs) {
        if (tab.pinned && unpinned) throw Error("Pinned tabs must come first.");
        unpinned ||= !tab.pinned;
        if (tab.groupKey !== previous) {
          if (previous !== null) finished.add(previous);
          if (tab.groupKey !== null && finished.has(tab.groupKey)) throw Error("Group tabs must be consecutive.");
          previous = tab.groupKey;
        }
      }
      if (lenient) tabs.forEach((t, i) => { t.active &&= tabs.findIndex(x => x.active) === i; });
      if (tabs.filter(t => t.active).length > 1) throw Error("Only one tab per window can be active.");
      return { groups, tabs, focused: !!win.focused };
    }).filter(win => !lenient || win.tabs.length);
    if (!tabCount) throw Error("Snapshot contains no tabs.");
    return { version: 2, id: String(raw.id ?? id()).slice(0, 100), name: String(raw.name ?? "Imported snapshot").slice(0, 200),
      timestamp: Number.isFinite(raw.timestamp) && raw.timestamp >= 0 ? raw.timestamp : Date.now(), windows: clean };
  }
  function parseImport(input) {
    if (bytes(input) > 8 * 1024 * 1024) throw Error("Import exceeds the 8 MB limit.");
    if (input?.format && (input.format !== "tabfolio" || input.version !== 2)) throw Error("Unsupported export format.");
    const list = Array.isArray(input) ? input : input?.snapshots;
    if (!Array.isArray(list) || !list.length || list.length > 200) throw Error("Choose a file containing 1–200 snapshots.");
    const snapshots = list.map(raw => normalizeSnapshot(raw));
    if (new Set(snapshots.map(s => s.id)).size !== snapshots.length) throw Error("Duplicate snapshot IDs in import.");
    return snapshots;
  }
  return { defaults, colors, platforms, route, duplicateKey, duplicates, settings, parseDomain, parseGroupRules, RULE_LIMITS,
    bytes, id, normalizeSnapshot, parseImport, httpUrl };
})();
if (typeof module !== "undefined") module.exports = TF;
