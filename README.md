# TabFolio

A Chrome side panel that keeps every window grouped by site, or by groups you
define, and sorted A–Z. It finds tabs, reviews duplicates, and restores saved
window layouts.

## What's new in 4.0.0

Version 4.0.0 is **always organized**: TabFolio no longer tracks manual
arrangements. Every window is kept grouped by site and sorted A–Z, and changes
made by hand are put back (see [Always organized](#always-organized)).
**Your groups** gather several sites into one named group, such as *Sprint* for
Jira and GitHub (see [Your groups](#your-groups)). Snapshots keep working when a
tab has a very long address or an old snapshot can't be read, and background
errors appear once in the panel with a **Dismiss** button.

Removed: **Keep my arrangement** / **Manage automatically**, **Undo
organization**, **Merge same-name groups**, **Sort Groups**, the **Sort automatic
groups A–Z** setting, **Move**, **Rename**, **Keep this tab ungrouped**, and the
always-visible **Organize all tabs** command, which had nothing to do while
automation was running; **Organize now** replaces it while automation is paused
or off. Installing, updating or a Chrome update no longer regroups tabs while
automatic grouping is off or paused. Settings, Keep expanded choices and snapshots
carry over from 3.x.

## What was new in 3.0.0

Version 3.0.0 adds these features and improvements over version 2:

- **Searchable side panel:** find tabs by title, URL or group name in the current
  window or across all windows. Open it from the toolbar, page context menu or
  **Alt+Shift+F**; use `/`, arrow keys, Enter and Escape to search and navigate.
- **Tab and group controls:** focus a tab and its window, move tabs into groups
  across windows, keep tabs ungrouped, and rename, expand or collapse groups.
- **Protected manual arrangements:** choose **Keep my arrangement** or **Manage
  automatically** per group. Native Chrome edits are respected, and preferences
  can be recovered across browser restarts. Unknown groups are protected on upgrade.
- **Keep expanded and timed pause:** exempt individual groups from collapse or
  pause automatic organization for 15, 30 or 60 minutes, with automatic expiry.
- **Undo organization:** restore the last automatic grouping/sorting operation
  while its resulting layout is unchanged, then protect the restored arrangement.
- **Merge same-name groups:** combine groups with identical, non-empty names
  within each selected window, preserving the leftmost group's color and ordered
  members. Also available as **Merge identical groups** in the page context menu.
- **Sort Groups:** explicitly sort protected or automatic groups A–Z using
  case-insensitive natural number order, stable ties and unnamed groups last.
  Merge and sort use the selected window scope independently of search.
- **Safer site routing:** distinguish domain identity from group names and reuse
  matching protected site groups, including renamed groups with saved identities
  and matching sites in explicitly merged groups.
- **More reliable idle collapse:** default to a full 10 minutes after leaving or
  expanding a group, preserve custom delays, and keep active and Keep expanded
  groups open during automatic or bulk collapse.
- **Duplicate review and cleanup:** show a toolbar duplicate count, review exact
  URL matches across windows, and close explicitly selected copies after
  confirmation. Active, pinned and audible tabs are protected, and at least one
  copy remains.
- **Full-window recovery:** snapshots now include pinned and ungrouped tabs,
  tab order, selected tabs, window focus and group preferences. Restore a complete
  layout into separate new windows or restore just one group.
- **Searchable snapshot history and backups:** preview saved layouts, search by
  date, site, title or group, export all snapshots or one snapshot, and import
  validated JSON backups. Legacy snapshots remain readable.
- **Dependable snapshot storage:** capture manually with scheduling disabled,
  see actual storage use, and retain snapshots within count and byte limits.
  Serialized writes prevent lost updates; restore results report skipped URLs,
  partial failures and interrupted restores while protecting opened tabs.
- **Dedicated settings and refreshed interface:** edit domain lists in batches,
  configure shortcuts, and use responsive light/dark pages with accessible
  labels, keyboard focus and live action feedback.
- **Reduced permissions:** duplicate review replaces page-title warning injection.
  TabFolio no longer requests scripting or broad host permissions, and excludes
  private browsing data from snapshots, duplicate review and durable preferences.

Versions 3 and 4 require **Chrome 116 or newer**. See [FEATURES.md](FEATURES.md)
for a list of every feature, [CHANGELOG.md](CHANGELOG.md) for the complete release
log, and [VALIDATION.md](VALIDATION.md) for automated coverage and pending live
Chrome checks.

## Install or update

Requires **Chrome 116 or newer**. No build step is needed to run the extension.

Download and extract `tabfolio-v4.0.0.zip` from the
[v4.0.0 release](https://github.com/osamaao/TabFolio/releases/tag/v4.0.0), or clone
this repository.

1. Open `chrome://extensions` and enable **Developer mode**.
2. Select **Load unpacked** and choose the extracted release folder or this
   repository. For an existing install, click **Reload** on TabFolio's card.
3. Pin TabFolio in Chrome's toolbar and click it to open the side panel.

Since version 3, a side panel replaces the settings popup. Settings are available
from the panel or Chrome's extension options. Your existing settings and legacy
snapshots are retained. Updating from 3.x to 4.0.0 removes its saved
manual-ownership data and keeps your **Keep expanded** choices. After installing
or updating, TabFolio organizes all windows if automatic grouping is on and not
paused.

Updating from version 2: its warning symbols in already-open page titles may
remain until those pages reload. Versions 3 and later do not inject scripts or run
page-title observers.

## Find tabs

Search by title, URL, or group name. Select **Current window** or **All windows**.
Click a result to focus its tab and window.

- **Alt+Shift+F** opens TabFolio. `/` focuses search within the panel.
- **Up/Down** moves between results; **Enter** switches to the highlighted tab;
  **Escape** in the search box clears it.
- **Alt+Shift+C**, **Collapse idle** in the panel, or **TabFolio → Collapse idle
  groups** on a page immediately collapses every group in that window except the
  active group and groups marked Keep expanded, however recently they were used.
- Customize shortcuts at `chrome://extensions/shortcuts` or from Settings.

The panel's status bar shows whether automation is active, paused (with the time
left) or off. When something fails in the background, such as an automatic
snapshot or a grouping pass, the panel shows the error once with a **Dismiss**
button; it doesn't replace the result of an action you just took, and dismissing
it in one window's panel removes it from the others.

While automatic grouping is paused or off, the panel shows **Organize now** next to
the automation status. It applies the rules below once to every normal window,
regardless of the panel's window selector or search, without resuming automation
or changing settings. While automation is running it is hidden: every window is
already organized. The result reports moved tabs, created and renamed groups,
ungrouped tabs, sorted windows and any failures; a second run reports that
everything is already organized and makes no changes. It is unavailable while a
snapshot is being restored.

When **Review duplicate tabs** is on in Settings, the toolbar badge counts the
extra copies open across windows, and the panel's **Duplicates** view lists them.
Duplicate review uses exact parsed HTTP/HTTPS URLs. Queries, parameter order,
fragments, protocols, and paths remain significant; similar pages are not treated
as interchangeable. Review shows all copies of a matching URL across windows.
Choose the copies to close, then confirm. Active, pinned, audible and private tabs
are protected; TabFolio rechecks URLs and retains at least one copy. Unsaved page
content in explicitly closed tabs cannot be recovered by TabFolio.

## Always organized

While **Group tabs automatically** is on and automation is not paused, TabFolio
owns the layout of every normal window:

- Every web tab is in its site's group. Each site has one group per window, named
  after the site: `github.com` → **github**, and `blog.example.co.uk` →
  **example**. Known platforms such as Google and GitHub split by product
  subdomain: `docs.google.com` and `maps.google.com` get separate groups. Add your
  own platform domains in Settings.
- When two sites in one window share a short name, both groups use their full
  domains, for example **docs.google.com** and **docs.github.com**. After the
  other site's tabs close, the short name returns at the next check, within about
  a minute.
- Groups are kept in A–Z order (case-insensitive, natural number order, unnamed
  groups last). When TabFolio reorders them it moves them after pinned and
  ungrouped tabs; an ungrouped tab opened later, such as a new tab, stays where
  Chrome put it.
- Pages that are not HTTP/HTTPS (new tabs, `chrome://` pages) and excluded sites
  are ungrouped. Pinned and private tabs are never touched. Tabs never change
  windows.
- Sites listed in one of [your groups](#your-groups) join that group instead of
  their own site group.

TabFolio does not track or protect changes made by hand. If you drag a tab into
another group or out of its group, make your own group, rename a group, or drag
a group out of order, TabFolio puts it back right away. If you are still dragging,
it retries every half second for up to a minute, then leaves the rest to the
once-a-minute check. A group you made yourself is split into site groups: the
site with the most tabs in it that doesn't already have a group in that window
keeps it, renamed after the site. Group colors are kept; new groups get a color
chosen from the site's name. Reordering tabs inside a group is left alone. To keep
a site out of groups, exclude it in Settings or choose **TabFolio → Exclude this
domain** on the page, which excludes that page's host name. To arrange tabs your
own way for a while, pause automation or turn off automatic grouping.

TabFolio reorganizes a window whenever a tab in it opens, navigates, changes
group or is pinned or unpinned, when a tab is moved into it from another window,
when a group in it is renamed or moved, when settings change, and on browser
startup and extension install or update. Closing tabs doesn't trigger a pass, and
changes made while a snapshot is being restored are left for later. A
once-a-minute check catches anything missed, including a pause that has expired.
Install, update and Chrome updates follow your settings: nothing moves while
automatic grouping is off or paused.

Each group in the panel has **Group options**: **Keep expanded**, and a button to
expand or collapse the group in Chrome. Keep expanded exempts the group from
automatic and bulk idle collapse, and a group with it can't be collapsed from the
panel. The choice is stored by the group's name, so it survives browser restarts
and applies to every group with that name in any window. If the name changes,
for example when **github** becomes **github.com** because github.io opened in the
same window, the choice applies again only once the name returns. Unnamed groups
can't use it.

**Idle collapse defaults to 10 minutes** (1–60 in Settings), measured from
leaving a group or expanding it. It works whether or not automatic grouping is on.
Active groups in every window stay open. Checks run once a minute and may be
delayed by sleep; no group should collapse before its full idle delay. A saved
custom delay is preserved. Pause automation for 15, 30 or 60 minutes from the
panel; a pause stops both grouping and idle collapse, and expires automatically.
Groups already idle beyond the delay can collapse once automation resumes.

## Your groups

Gather several sites into one named group in every window, for example **Sprint**
for Jira, Confluence and GitHub. In **Settings → Your groups**, write one group per
line: a name, a colon, then domains separated by commas:

```text
Sprint: atlassian.net, github.com
Reading: arxiv.org, medium.com
```

Each domain includes its subdomains, and a domain can be listed in only one group.
When a site matches more than one group, for example through a parent domain, the
first line wins; excluded sites stay ungrouped. A site that shares a group's name,
ignoring capitalization, uses its full domain instead (**github.io** next to your
**GitHub** group). Renaming a group in Settings renames it in every window;
removing it returns its sites to their own groups. Group names can be up to 40
characters and can't contain a colon. You can create up to 20 groups with 30
domains each, within Chrome's sync size limit; Settings says which line to fix
when one isn't valid. Groups sync with your Chrome preferences.

To add the page you're on, right-click it and choose **TabFolio → Add this site
to** and a group; the menu appears only on web pages. TabFolio adds the page's
host name, such as `acme.atlassian.net`. The site leaves any other group, and is
removed from the excluded list if it was listed there by that exact name; a
site excluded through a parent domain stays excluded. A group that already has 30
domains refuses the site and the panel shows why. **Create a group in Settings…**
in the same menu opens Settings.

## Saved snapshots

Automatic capture defaults to every **60 minutes** (1–1,440 in Settings), retaining
up to **50 snapshots** (1–200). Manual capture with **Take snapshot** works even
when automatic capture is disabled. A snapshot records normal, non-private windows,
which window was focused, group names, colors, collapsed state and Keep expanded,
tab order, pinned and active tabs, and ungrouped tabs. It records URLs and layout,
not page contents, login state, navigation history, form edits, or window
geometry. On first install, TabFolio organizes your windows (when automatic
grouping is on, the default) and then takes a first snapshot.

Open **Saved snapshots** to:

- Search by date, site, page title or group name and preview a saved layout.
- Restore the complete layout into separate new windows, or restore one group.
- Export all snapshots or one snapshot to a JSON backup and import it later.
- Delete individual snapshots, or delete all of them, including any set aside as
  unreadable, after confirmation.

Restoring opens new windows; existing windows stay open. Only HTTP and HTTPS
pages are reopened. Internal Chrome pages, local files, JavaScript URLs and
extension pages are marked **Will skip** in the preview and counted as skipped.
A group holding the active tab, or marked Keep expanded, is restored expanded
even if it was saved collapsed. The result reports skipped URLs, these
adjustments and individual failures; successfully opened tabs are retained on
partial failure. When automatic grouping is on, restored windows are then
organized by site and your groups, and sorted A–Z, like every other window; turn
it off or pause it first to keep a snapshot's original groups. If restoration is
interrupted by worker termination, the panel shows a notice the next time the
worker starts. The opened tabs are kept, and they are organized like other
windows when automatic grouping is on; check them before retrying.

A tab that can't be saved, such as one whose address is longer than 32 KB (some
web tools keep their whole state in the address), is left out of that snapshot
and the rest is saved; manual capture says how many tabs were left out. A snapshot
holds up to 5,000 tabs. When no normal windows are open, automatic capture skips
quietly. A saved snapshot that can no longer be read is set aside so the others
keep working; **Saved snapshots** offers to export it unchanged or delete it.
Imported files are still checked strictly and rejected whole.

Legacy group-only snapshots remain readable and can be exported in the new
versioned format. Their saved window IDs recover window boundaries; information
that the old format never captured (such as pinned or ungrouped tabs) cannot be
recreated.

All snapshot mutations share a queue. Capture evicts the oldest entries to honor
both the count limit and a **6 MB snapshot budget**, with room reserved for other
extension data. Lowering the limit in Settings takes effect at the next capture or
deletion. Import validates the entire file, rejects malformed layouts and
oversized files (8 MB maximum), skips snapshot IDs already present, and fails
without changing storage if it would exceed retention limits. Import never evicts
existing snapshots. The manager displays actual stored bytes.

Snapshots are device-local and are **removed when the extension is uninstalled**.
Export a backup before uninstalling or moving machines. Neither snapshots nor tab
URLs are uploaded to a TabFolio server.

## Permissions

| Permission | Purpose |
| --- | --- |
| `tabs` | Read titles and URLs; focus, move and explicitly close selected tabs |
| `tabGroups` | Read and manage groups |
| `sidePanel` | Persistent tab control panel |
| `contextMenus` | Open the panel, add a site to one of your groups, exclude a site, collapse idle groups |
| `storage` | Synced preferences and your groups, local snapshots, pause, Keep expanded choices and idle timestamps, and the current background notice |
| `alarms` | The once-a-minute idle and organization check, and automatic snapshots |

No host permissions, content scripts or `scripting` permission are requested.

## Development and verification

Node.js 18+ is used for development checks. Install test dependencies with `npm ci`.

```sh
npm test
npm run check
```

The automated suite uses a Chrome API harness and a DOM implementation. It covers
idle boundaries, worker and browser restarts, site grouping and A–Z order, snap-back
of hand-made changes, your groups, lifecycle events, duplicate review,
layout restoration, snapshots that survive bad tabs and unreadable entries,
interruptions, import validation, quota failures, races and
100-tab grouping. DOM tests check UI behavior; they do not verify Chrome rendering.
See [VALIDATION.md](VALIDATION.md) for the live Chrome acceptance checklist and
current verification status, and [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md)
for the original 3.0 implementation plan.

```text
background.js       Chrome events, commands, messages, context menus, migration and lifecycle
core.js             Shared settings, site and group-rule routing, exact URL matching and snapshot validation
automation.js       Operation queue, background notices, per-window reconciliation (groups, A–Z order),
                    Keep expanded and duplicate closing
activity.js         Persistent idle timestamps and collapse checks
recovery.js         Snapshot capture, retention, set-aside of unreadable snapshots, import and restoration
panel.html/js       Searchable tab side panel, duplicate review, notices and Organize now
settings.html/js    Settings page, including your groups
snapshots.html/js   Snapshot search, preview, restore and backup
ui.js / styles.css  Shared interface helpers and responsive light/dark styles
tests/              Chrome API harness, regression suite and static checks
```

MIT license. Issues and pull requests are welcome.
