# Status and next steps

## Resume from a clean baseline

Start on `main` in a fresh clone, or check the branch and local changes in an existing checkout. Use Git and Node.js 20+ from the repository root. These commands leave the working tree alone. The fetch and remote listing require network access.

```sh
git status --short --branch
git fetch --no-tags origin main
git ls-remote --heads --tags origin
git log -5 --oneline origin/main
git rev-parse HEAD
node --version
node --test test/cleanup.test.mjs test/sync.test.mjs
```

Tests run against the **working tree**. If it differs from `origin/main`, record the difference or use a separate clean clone. Check [releases](https://github.com/qayshp/gmail-cleanup-scripts/releases), [issues](https://github.com/qayshp/gmail-cleanup-scripts/issues) and [pull requests](https://github.com/qayshp/gmail-cleanup-scripts/pulls) for changes since the checkpoint. A fork has its own release history.

## Release candidate · 2026-12-29 Pacific time

The v1.1.0 working tree based on `fe4ce4e` changes both mail scripts. Neither manifest nor the updater changed from v1.0.1. All 35 offline tests passed on Windows with Node.js 24.18.0. The last confirmed live release at this checkpoint was v1.0.1. Verify the current tag and installed revision independently before assuming deployment.

- [Archive changes](maintenance.md#archive-logic) cover a Sony sign-in request, Todoist new-device alerts, 24-hour visibility for eligible GitHub run failures and opt-in routine notices. A second GitHub search recovers failures after they age out of the recent-mail window. Conflicting actor headers previously let a bot header hide a human message. The regression test failed before the fix and passed afterward.
- [Spam timing](maintenance.md#choose-or-change-the-wait) remains seven unchanged days by default. First-scan deletion is a private opt-in for the same six patterns. The synthetic tests exercise both modes, including changes between reads. Neither preview nor a successful release demonstrates a live deletion.
- Read-only comparisons against authorized mailbox samples informed the rules. Only synthetic fixtures are checked in. Sender queries, snippets and timestamps can differ in a live installation. Validate both the search and the final decision.

**Next check.** Confirm the owner release, its exact source, CI and both installed packages as described in [deployment](deployment.md#publish-an-update). Check the [mail summaries](maintenance.md#read-an-execution) for the expected mode and actions. Leave the scope unchanged if a real example differs from a fixture and investigate the discrepancy first.

### Artifact inventory

At the start of this review, `main` was the only local and remote branch. Both previous tags were ancestors. No open issues, pull requests, forks, release attachments or Actions artifacts required integration. One primary worktree, no stashes, no pending or ignored files and no unreachable commits were found. Unreachable tree objects and an earlier status draft contained no additional implementation.

| Other copy | Disposition |
| --- | --- |
| Separate check clone at `4a10f14` | Clean historical snapshot. Its original mail examples and tests are in main's history. |
| Seven-file updater preview | Five files match v1.0.0. The updater and test prototypes were superseded by [the tracked updater](../sync/Code.gs) and [its tests](../test/sync.test.mjs). All original scenarios survive. See [why polling changed](deployment.md#maintain-the-updater). |

The copies were left intact. Use this repository for future edits. The inventory covers the project workspace and associated GitHub repository. Private settings, live mailbox observations and execution details stay outside public Git. Recheck other machines separately if they have independent clones.

## Earlier checkpoint · 2026-12-27 Pacific time

The only remote branch was `main`. No open issues or pull requests were found. Later documentation commits need no new mail release.

| Component | Evidence | Limits |
| --- | --- | --- |
| [v1.0.1](https://github.com/qayshp/gmail-cleanup-scripts/releases/tag/v1.0.1) · [1070e06](https://github.com/qayshp/gmail-cleanup-scripts/tree/1070e06a7662a822e5312044260bb5fc13af636e) | The latest stable release came from the owner. Its source pin and lightweight tag matched. All 27 tests passed on Windows with Node.js 24.18.0 from a clean checkout and an isolated tag export. Both [branch CI](https://github.com/qayshp/gmail-cleanup-scripts/actions/runs/52215605675) and [tag CI](https://github.com/qayshp/gmail-cleanup-scripts/actions/runs/52216057601) passed. | Push events observed. The workflow also covers pull requests. These tests simulate Gmail and the deployment services. |
| Private updater · manual revision `cbfde00` | The installed source and manifest matched the updater in v1.0.1. Before release, `previewSync` confirmed v1.0.0 with no pending changes. After publication, it identified only the archive project for update. | The updater never installs its own source. A preview shows planned writes and cannot confirm installation. |
| Automatic deployment · v1.0.1 | The first hourly `syncRelease` deferred on a GitHub rate limit, leaving v1.0.0 installed. The next time-driven run updated only `archive` and logged `Verified v1.0.1`. The installed SHA and both package hashes matched the tag. The deferral counter cleared and a new `previewSync` returned an empty change list. | One private installation. No manual sync or edits to the Google projects. A scheduled check can show Completed even when it defers. |
| Mail projects · v1.0.1 | Both previews passed. The next time-driven `archiveExpired` and `cleanSpam` runs each completed with a live summary. Archive passed 16 classification, 4 age and 6 GitHub checks. Spam passed 41 simulated checks. Each of the three projects retained one time-based trigger. Owner settings, the GitHub login, archive checkpoints and Spam records were present. | Neither scheduled run changed mail. The new classification cases and permanent deletion path were tested with synthetic messages. |

To reproduce the source comparison, fetch the tags if missing. The first diff should list only `archive/Code.gs`. The second should be empty.

```sh
git fetch --no-tags origin refs/tags/v1.0.0:refs/tags/v1.0.0 refs/tags/v1.0.1:refs/tags/v1.0.1
git diff --name-only v1.0.0 v1.0.1 -- archive spam
git diff --exit-code cbfde00 v1.0.1 -- sync
```

## Earlier verification · 2026-12-27 Pacific time

| Component | Evidence | Limits |
| --- | --- | --- |
| [v1.0.0](https://github.com/qayshp/gmail-cleanup-scripts/releases/tag/v1.0.0) · `b4d2932` | The lightweight tag and release pin agreed. All 19 offline tests passed from an isolated export of the tag. | Its updater predates the rate-limit fixes. |
| [Source at cbfde00](https://github.com/qayshp/gmail-cleanup-scripts/tree/cbfde00ba9443e1be2ac3e60a94edf5b8d26a22e) | All 22 offline tests passed on Windows with Node.js 24.18.0. Both mail directories are identical to v1.0.0. | Local simulations, no hosted CI result. |
| Mail projects · v1.0.0 | One private installation was read back after migration. Both previews passed. Later time-driven runs of `archiveExpired` and `cleanSpam` each produced a live summary. | The permanent deletion path was exercised with fake services. No seven-day deletion was demonstrated in the reviewed run. |
| Private updater · [manual revision cbfde00](https://github.com/qayshp/gmail-cleanup-scripts/tree/cbfde00ba9443e1be2ac3e60a94edf5b8d26a22e/sync) | The initial installation and first scheduled check used `892b31a`. After the final change, manual and time-driven `syncRelease` runs both reported `Already installed v1.0.0`. | The unchanged-tag check skips file comparison. Those runs demonstrated idle polling only. |

## Changes in v1.0.1

- [Archive rules](maintenance.md#archive-logic) now keep recognized incident warnings visible even in code messages. The searches include the Maps Timeline sender for new-device notices with generic subjects. This change leaves existing checkpoints in place. It does not restore or rescan older mail.
- The [mail tests](../test/cleanup.test.mjs) turn a one-off simulation at `cbfde00` into regression coverage for three search windows, duplicate IDs, multiple pages and interrupted scans. They also check that an incomplete Spam listing preserves timers and that a retry can finish. The Spam script, delays, permissions and installed updater stayed unchanged.
- The first [GitHub Actions run](https://github.com/qayshp/gmail-cleanup-scripts/actions/runs/52215211587) passed on `3c39286` with the previous suites. The workflow tests pushes and pull requests. The updater requires a [stable release](deployment.md#publish-an-update) published by the owner.

## Where to continue

The new warning and search cases failed against the previous archive code and passed after the fixes. Simulated results establish query construction and message handling. They cannot demonstrate Gmail's live search behavior.

**For the next rule change**, add a representative synthetic match and a near miss. If a suitable real example is available with permission, check the [search terms and classifier](maintenance.md#archive-logic) separately. Verify the intended example reaches the rule at its age threshold and the near miss stays visible. Keep private message details out of the repository.

**For the next release**, compare both mail projects to the installed version, verify CI for the exact commit and follow the [release guide](deployment.md#publish-an-update). Check the time-driven execution for the final `Verified` line. The changes list is written before any project update.

## What requires private access

Code review, documentation and [offline tests](../README.md#test-and-maintain) need no mailbox or special hardware. For a real installation, ask the owner to check [My Projects](https://script.google.com/home) in the trigger creator's account or provide a sanitized outcome. Keep IDs, properties, logs, message data and credentials private. See [data handling](../PRIVACY.md).

Compare the actual projects with their respective revisions. The updater's `INSTALLED` record describes the mail pair only. Verify the updater's own source and manifest separately using [the manual procedure](deployment.md#maintain-the-updater). For any change, follow the [contributor checklist](../AGENTS.md#before-handing-off).
