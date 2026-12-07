# TabFolio 4 validation

Last checked: December 7, 2026.

## Automated checks

- `npm test`: 101 passing tests, zero failures.
- `npm run check`: JavaScript syntax, manifest, local assets, inline-script
  restrictions, duplicate HTML IDs and static form-label references.

The regression suite loads the production worker into a Node VM with a simulated
Chrome API. `tests/always-organized.test.cjs` covers the always-organized model:

- New tabs join their site group; new sites get a named group; groups stay A–Z.
- Navigation moves a tab to its new site; emptied groups disappear.
- Snap-back of a tab dragged into another group, out of its group, or into a
  hand-made group; a renamed group gets its name back with color and members kept;
  a group dragged out of order is re-sorted.
- Hand-made mixed groups split by site, with the majority site adopting the group.
- Non-web pages and excluded sites are ungrouped, including excluding a site from
  the page context menu; pinned and private tabs are never touched.
- Shared short labels (`docs.google.com` / `docs.github.com`) use full domains,
  and return to the short label when only one site remains.
- Per-window independence; tabs never change windows.
- Automatic grouping off and timed pause stop all changes; resuming, re-enabling
  and the once-a-minute check reorganize.
- `install`, `update`, `chrome_update` and `shared_module_update` never regroup
  while automatic grouping is off; install organizes before the first snapshot
  when it is on.
- **Organize now** (the `organizeAllTabs` action) while off or paused, without
  changing settings, with a no-op repeat that performs zero native edits.
- Retry after Chrome refuses edits during a tab drag, including a second
  window that hits a drag while a retry is pending; partial failures reported
  and repaired by the next pass.
- Restored snapshots are organized; legacy manual-ownership storage is removed
  while Keep expanded choices are migrated.
- Generic site naming (subdomains, country-code domains, platforms, localhost,
  IPv4/IPv6 with ports) and a 100-tab convergence check.

`tests/group-rules.test.cjs` covers your groups: several sites and their
subdomains in one named group, applying, renaming and removing rules, a rule
keeping its name when a site shares it, exclusions winning, snap-back into a rule
group, the **Add this site to** menu (listing, moving a site between groups,
removing it from exclusions, rebuilding on change), and normalization and
sync-size limits.

`tests/snapshot-resilience.test.cjs` covers capture with a tab URL over 32 KB,
leaving tabs out without breaking group order or restore, capture with no open
windows, legacy snapshots with empty tab URLs, setting aside an unreadable saved
snapshot without blocking view, capture, delete or restore, strict imports, and
the 5,000-tab cap.

Other suites cover the 10-minute idle boundary, departure and expansion timing,
brief visits, concurrent activity updates, worker and browser restarts, Keep
expanded by group name across new group IDs, pause, exact duplicate matching and
explicit close protection, full-window snapshot capture and restore, partial
failures, interrupted restores, legacy snapshot migration, import validation,
quota errors, concurrent snapshot writes, private-window exclusion, callback-based
menus, background notices shown once and dismissed without hiding action
results, and the side panel, Settings and Snapshots pages through a DOM.

## Live Chrome status

**Not verified in a live browser.** Automated checks establish regression
coverage, not confirmation of Chrome rendering or native integration. Chrome 116+
is the declared minimum; it has not been tested on an actual Chrome 116
installation in this environment.

## Live acceptance checklist

Use a disposable Chrome profile with test tabs for destructive-action checks.

- [ ] Reload TabFolio from `chrome://extensions`. Confirm there are no manifest
  or worker errors and the toolbar action opens the native side panel. Check
  shortcuts and the context-menu actions, including **Add this site to**, also
  after a browser restart. Verify **Add this site to** and **Exclude this
  domain** appear only on web pages.
- [ ] With automatic grouping on, open tabs for several sites in two windows.
  Verify one group per site per window, site names, A–Z order, and that no tab
  changes window.
- [ ] Drag a tab into another group, out of its group, and into a new group made
  with Chrome's menu. Verify each returns to its site group once the drag ends,
  with no error shown. Hold a drag for several seconds and confirm the retry.
- [ ] Rename and recolor a site group. Verify the name returns and the color stays.
  Drag a group out of A–Z order and verify it is re-sorted.
- [ ] Build a group named "Research" with two github.com tabs and one arxiv.org
  tab. Verify it becomes **github** (same color) and the arxiv tab gets **arxiv**.
- [ ] Open github.com and github.io in one window; verify **github.com** and
  **github.io** labels. Close github.io and verify **github** returns within
  about a minute.
- [ ] Exclude a site from the page context menu; verify its tabs leave their
  group. Open `chrome://settings` from inside a group and verify it is ungrouped.
- [ ] Turn off automatic grouping, arrange tabs by hand, then reload the extension
  and restart Chrome. Verify nothing moves. Repeat with automation paused. Resume
  and verify the window is organized within a minute.
- [ ] Verify **Organize now** is hidden while automation runs and appears while
  paused or off. Run it while off: every window is organized, saved settings are
  unchanged, and a second run reports that everything is already organized.
- [ ] In Settings → Your groups, add `Sprint: atlassian.net, github.com`. Verify
  Jira and GitHub tabs share one **Sprint** group in each window, sorted A–Z.
  Right-click another site and use **Add this site to → Sprint**. Rename and
  remove the group in Settings and verify every window follows.
- [ ] Open a tab whose address is longer than 32 KB and capture a snapshot.
  Verify it is saved without that tab and the message says one tab was left out.
- [ ] Trigger a background failure (for example, add a site to a group that
  already lists 30 domains). Verify the panel shows the notice once with
  **Dismiss**, that a following action's result isn't replaced by it, and that
  dismissing it in one window's panel removes it from another window's panel.
- [ ] Leave a group and verify it stays expanded for the full ten minutes, then
  collapses. Repeat with brief visits, manual expansion and worker termination.
  The one-minute alarm may delay collapse beyond the deadline.
- [ ] Set Keep expanded on a group, restart Chrome, and verify the group with the
  same name still stays expanded.
- [ ] Capture two windows containing pinned, ungrouped, active and grouped tabs.
  Restore with automatic grouping off and compare order, selection, names, colors
  and collapsed states. Restore again with it on and verify site grouping.
- [ ] Disable automatic snapshots and capture manually. Export a JSON file,
  import it, and verify duplicate IDs are skipped. Confirm a malformed or
  over-limit import leaves existing snapshots intact.
- [ ] Review duplicates with distinct query strings and fragments. Verify nothing
  is preselected, active/pinned/audible tabs are protected, cancellation closes
  nothing, and a confirmed selection retains at least one copy.
- [ ] Upgrade from 3.0.0 to 4.0.0 with Keep expanded groups and manual groups. Confirm Keep
  expanded survives, the custom idle delay survives, legacy snapshots remain
  readable, and the windows are organized by site.
- [ ] Inspect the panel at narrow and wide widths, and Settings and Snapshots at
  desktop and narrow widths in light and dark mode. Check text wrapping, contrast,
  keyboard focus, dialog focus containment, Escape, and focus after live refresh.

Snapshots preserve URLs and layout only. They do not preserve unsaved forms,
page state, cookies, navigation history or window geometry. These boundaries are
also described in README.md.
