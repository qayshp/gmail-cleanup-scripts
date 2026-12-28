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

## Verified checkpoint · 2026-12-27 Pacific time

The only remote branch was `main`. No open issues or pull requests were found. The revisions below identify the implementation tested, so later documentation commits need no new release.

| Component | Evidence | Limits |
| --- | --- | --- |
| [v1.0.0](https://github.com/qayshp/gmail-cleanup-scripts/releases/tag/v1.0.0) · `b4d2932` | The lightweight tag and release pin agreed. All 19 offline tests passed from an isolated export of the tag. | Its updater predates the rate-limit fixes. |
| [Source at cbfde00](https://github.com/qayshp/gmail-cleanup-scripts/tree/cbfde00ba9443e1be2ac3e60a94edf5b8d26a22e) | All 22 offline tests passed on Windows with Node.js 24.18.0. Both mail directories are identical to v1.0.0. | Local simulations, no hosted CI result. |
| Mail projects · v1.0.0 | One private installation was read back after migration. Both previews passed. Later time-driven runs of `archiveExpired` and `cleanSpam` each produced a live summary. | The permanent deletion path was exercised with fake services. No seven-day deletion was demonstrated in the reviewed run. |
| Private updater · [manual revision cbfde00](https://github.com/qayshp/gmail-cleanup-scripts/tree/cbfde00ba9443e1be2ac3e60a94edf5b8d26a22e/sync) | The initial installation and first scheduled check used `892b31a`. After the final change, manual and time-driven `syncRelease` runs both reported `Already installed v1.0.0`. | The unchanged-tag check skips file comparison. The final revision has yet to be observed installing a newer release. |

To reproduce the source comparison, fetch the tag if missing, then run the following. The first diff should be empty. The second should show the updater changes.

```sh
git fetch --no-tags origin refs/tags/v1.0.0:refs/tags/v1.0.0
git diff --exit-code v1.0.0 cbfde00 -- archive spam
git diff --stat v1.0.0 cbfde00 -- sync
```

## Changes since v1.0.0

- [Archive rules](maintenance.md#archive-logic) now keep recognized incident warnings visible even in code messages. The searches include the Maps Timeline sender for new-device notices with generic subjects. This change leaves existing checkpoints in place. It does not restore or rescan older mail.
- The [mail tests](../test/cleanup.test.mjs) turn a one-off simulation at `cbfde00` into regression coverage for three search windows, duplicate IDs, multiple pages and interrupted scans. They also check that an incomplete Spam listing preserves timers and that a retry can finish. No Spam code, delay, permission or updater change is needed.
- The first [GitHub Actions run](https://github.com/qayshp/gmail-cleanup-scripts/actions/runs/52215211587) passed on `3c39286` with the previous suites. The workflow tests pushes and pull requests. The updater requires a [stable release](deployment.md#publish-an-update) published by the owner.

## Where to continue

The release candidate passed 27 tests locally on Windows with Node.js 24.18.0. The new warning and search cases failed against the previous archive code and passed after the fixes. Simulated results establish query construction and message handling. They cannot demonstrate Gmail's live search behavior.

**Next verification for an authorized maintainer.** Confirm CI for the release commit. After publication, check **Executions** for a time-driven `syncRelease` with the new version and only `archive` changed. A deferred run can also show Completed. Confirm the saved SHA, an empty `previewSync` change list, the mail previews and both scheduled mail summaries.

## What requires private access

Code review, documentation and [offline tests](../README.md#test-and-maintain) need no mailbox or special hardware. For a real installation, ask the owner to check [My Projects](https://script.google.com/home) in the trigger creator's account or provide a sanitized outcome. Keep IDs, properties, logs, message data and credentials private. See [data handling](../PRIVACY.md).

Compare the actual projects with their respective revisions. The updater's `INSTALLED` record describes the mail pair only. Verify the updater's own source and manifest separately using [the manual procedure](deployment.md#maintain-the-updater). For any change, follow the [contributor checklist](../AGENTS.md#before-handing-off).
