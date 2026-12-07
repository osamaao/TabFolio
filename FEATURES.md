# TabFolio features

Every feature in TabFolio **4.0.0**. Items marked **New in 4.0** are new or
changed in this release. See [README.md](README.md) for details and
[CHANGELOG.md](CHANGELOG.md) for the full history.

## Always organized

- **Site groups in every window.** Every web tab joins its site's group, one group
  per site per window, named after the site (`github.com` → **github**). **New in 4.0**
- **Product subdomains split.** Known platforms such as Google, Microsoft, GitHub
  and Atlassian give each product its own group (`docs.google.com` → **docs**). Add
  your own platform domains in Settings.
- **Clear names when sites collide.** Two sites with the same short name in one
  window use their full domains (**github.com**, **github.io**). **New in 4.0**
- **A–Z order.** Groups stay sorted case-insensitively, with natural number order
  and unnamed groups last. **New in 4.0**
- **Changes made by hand are put back.** Tabs dragged between groups, hand-made
  groups, renamed groups and groups dragged out of order return to the rules,
  after the drag ends. Group colors are kept. **New in 4.0**
- **Left alone:** pinned tabs, private windows, non-web pages and excluded sites.
  Tabs never change windows.
- **Pause or turn off.** Pause automation for 15, 30 or 60 minutes, or turn off
  automatic grouping, to arrange tabs your own way.
- **Organize now.** While automation is paused or off, organize every window once
  from the panel without changing settings. **New in 4.0**

## Your groups — New in 4.0

- **Gather several sites into one named group**, such as
  `Sprint: atlassian.net, github.com`, in every window. Subdomains are included.
- **Edit in Settings**, one group per line, with a message naming the line to fix.
- **Add the page you're on** with **TabFolio → Add this site to** in the page's
  right-click menu.
- Groups sync with your Chrome profile and follow the same rules as site groups:
  sorted A–Z and put back when changed by hand. Up to 20 groups of 30 domains.

## Find and control tabs

- **Side panel** from the toolbar, the page's right-click menu or **Alt+Shift+F**.
- **Search** titles, URLs and group names in the current window or all windows;
  `/` to search, arrow keys to browse, Enter to switch, Escape to clear.
- **Status bar** showing whether automation is active, paused or off. **New in 4.0**
- **Background notices** shown once, with **Dismiss**, without hiding the result
  of the action you just took. **New in 4.0**

## Collapse idle groups

- **Automatic idle collapse** after 10 minutes by default (1–60), measured from
  leaving or expanding a group. Active groups in every window stay open.
- **Keep expanded** for any named group, remembered by name across browser
  restarts. **Changed in 4.0:** stored by group name.
- **Collapse others now** with **Alt+Shift+C**, the panel's **Collapse idle** button
  or the right-click menu.

## Duplicate review

- **Toolbar count** of extra copies across windows.
- **Exact URL matching:** queries, their order, fragments and protocols count.
- **Close only what you choose**, after confirmation. Active, pinned, audible and
  private tabs are protected, and at least one copy always stays open.

## Snapshots and recovery

- **Automatic snapshots** every 60 minutes by default, keeping up to 50, plus
  manual capture at any time.
- **Full layouts:** windows, groups, colors, collapsed state, tab order, pinned,
  active and ungrouped tabs.
- **Search and preview** saved snapshots; **restore** a full layout into new
  windows or a single group.
- **Export and import** JSON backups, validated before anything is stored.
- **Snapshots that keep working.** A tab that can't be saved, such as one with an
  address over 32 KB, is left out instead of failing the snapshot. A saved
  snapshot that can't be read is set aside so the others keep working, and can be
  exported unchanged or deleted. **New in 4.0**
- **Storage limits:** count retention and a 6 MB budget, with actual usage shown.

## Privacy and permissions

- No content scripts, page injection, `scripting` or host permissions.
- Private windows are excluded from grouping, snapshots and duplicate review.
- Snapshots stay on your device; nothing is sent to a TabFolio server.

Requires **Chrome 116 or newer**.
