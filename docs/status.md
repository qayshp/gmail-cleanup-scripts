# Status and next steps

## Resume from a clean baseline

Start on `main` in a full clone, or check the branch and local changes in an existing checkout. Use Git, Node.js 24 and Python 3.10+ from the repository root. These commands leave the working tree alone. The fetch and remote listing require network access.

```sh
git status --short --branch
git fetch --no-tags origin main
git ls-remote --heads --tags origin
git log -5 --oneline origin/main
git rev-parse HEAD
node --version
node --test test/cleanup.test.mjs test/sync.test.mjs test/deploy.test.mjs
python3 -B -m unittest discover -s test -p setup_test.py
```

Tests run against the **working tree**. If it differs from `origin/main`, record the difference or use a separate clean clone. Check [releases](https://github.com/qayshp/gmail-cleanup-scripts/releases), [issues](https://github.com/qayshp/gmail-cleanup-scripts/issues) and [pull requests](https://github.com/qayshp/gmail-cleanup-scripts/pulls) for changes since the checkpoint. A fork has its own release history.

## Scheduled deployment verified · 2027-01-02 Pacific time

Both mail projects now match [v1.1.2](https://github.com/qayshp/gmail-cleanup-scripts/releases/tag/v1.1.2). The owner-published stable release, lightweight tag and source pin agreed on `eb5571449b4a23ea921cb9bbecc4163b46ee3a2e`. [Branch CI](https://github.com/qayshp/gmail-cleanup-scripts/actions/runs/52727354186) and [tag CI](https://github.com/qayshp/gmail-cleanup-scripts/actions/runs/52833270546) passed.

- The [protected preview](https://github.com/qayshp/gmail-cleanup-scripts/actions/runs/52832903305) matched both v1.1.1 packages. The owner reported removing the old `syncRelease` trigger and enabling Actions polling. Keep the standalone updater installed and its trigger off.
- After production approval, [scheduled Actions run 52872492500](https://github.com/qayshp/gmail-cleanup-scripts/actions/runs/52872492500) on `9e83601` updated and read back archive only. It confirmed fresh time-driven completions of `archiveExpired` and `cleanSpam`, rechecked both projects and recorded [mail/verified](https://api.github.com/repos/qayshp/gmail-cleanup-scripts/commits/eb5571449b4a23ea921cb9bbecc4163b46ee3a2e/status) at 08:23 UTC on January 2. No manual deployment or retry. The [next scheduled check](https://github.com/qayshp/gmail-cleanup-scripts/actions/runs/53265046224) recognized v1.1.2 and skipped deployment and recording.
- Process completion cannot establish mailbox outcomes. Check [private execution summaries](maintenance.md#read-an-execution), the daily scan, effective notice and Spam settings and trigger counts separately. Actions leaves the standalone updater and its `INSTALLED` and `THROTTLED` records untouched.

**Next release** — The [v1.1.3 candidate](https://github.com/qayshp/gmail-cleanup-scripts/commit/5cdae3c6ba4ec3a013c303f86abaafda16e19f42) changes both mail scripts and preserves both manifests. Its clean checkout passed all 42 tests at that revision on Linux with Node 24.22.3. [Push CI](https://github.com/qayshp/gmail-cleanup-scripts/actions/runs/52822380838) passed. Only `main` existed remotely at the start of this review, with no open issues or pull requests.

The [pre-approval review](actions.md#review-a-production-deployment) uses public files only. On the changes based on `9e83601`, Linux, Node 24.22.3 and Python 3.12 passed 50 Node tests and six Python tests. The simulated v1.1.3 review matched the complete Git diff for both mail packages. This covers summary generation, not GitHub rendering.

Require passing CI and the Mail release rehearsal on the updated `main` before [publishing the pinned release](actions.md#controlled-cutover). Wait for scheduled discovery and owner review. Require read-back of both changes, fresh hourly completions and `mail/verified` on the candidate commit. Keep `main` stable through verification.

## Historical migration notes · 2026-12-30 Pacific time

The verified cutover above supersedes the pending setup and release steps below. Retain the earlier results for troubleshooting.

### Optional Cloud authorization fallback

The production environment now exists. A read-only check confirmed the expected sole reviewer, self-review setting and main branch restriction. Listing environment secrets returned 403 for the Cloud integration. Their presence and the other setup's completion are unknown. Avoid duplicate authorization. The [private Cloud fallback](actions.md#private-cloud-fallback-for-google-consent) adds a separate Web client path to the original helper. On Linux with Python 3.12, six tests passed against synthetic responses and local HTTP callbacks on the changes based on `b620ea1`. No live consent, secret upload or hosted callback was attempted. First check for completion of the existing setup. If it succeeded, proceed directly to the protected preview.

### Protected Actions migration

This plan supersedes the proposed manual updater upgrade below for the Actions trial. Keep the updater installed. Start with [setup and cutover](actions.md). No production credentials or Google changes were made. Environment creation returned HTTP 403 under the integration. The owner must run the setup helper locally. Do not publish either candidate before the protected preview and updater pause.

At [4e70c31](https://github.com/qayshp/gmail-cleanup-scripts/commit/4e70c31), [authenticated discovery](https://github.com/qayshp/gmail-cleanup-scripts/actions/runs/52825313424) verified v1.1.1 on GitHub and skipped both production jobs. Linux, Node 24.22.3 and Python 3.12 passed 46 Node tests and two Python tests. Actionlint 1.7.7 accepted both workflows. Independent reproduction passed and identified a missing self-review check, now covered by the environment test. Simulated OAuth and scheduled runs verified both upgrades and repeat runs without duplicate writes. No live OAuth exchange, protected approval, write or scheduled Google execution has been verified. First require a clean v1.1.1 preview. Then verify v1.1.2 at `eb5571449b4a23ea921cb9bbecc4163b46ee3a2e` before v1.1.3 at `5cdae3c6ba4ec3a013c303f86abaafda16e19f42`.

### Follow-up mail rules

**Keep the deployment test pinned.** The approved v1.1.2 candidate is [eb55714](https://github.com/qayshp/gmail-cleanup-scripts/commit/eb5571449b4a23ea921cb9bbecc4163b46ee3a2e), with [passing CI](https://github.com/qayshp/gmail-cleanup-scripts/actions/runs/52727354186). A simulated scheduled upgrade from v1.1.1 wrote archive only, then skipped the installed tag. No live upgrade or release was observed. Private browser access failed before sign-in. The earlier updater-only plan below is historical. Keep this exact release pin for Actions. Do not publish the follow-up until the scheduled v1.1.2 verification is recorded.

The follow-up changes both mail packages. See [notice searches](maintenance.md#optional-routine-notices) and [Spam checks](maintenance.md#spam-logic). No manifest or updater change. Linux and Node 24.22.3 passed 42 offline tests including the new boundaries, cached misses, both deletion modes and rejection of zero dates. These simulations cannot establish actual query results or live deletion. Before the next approved release verify both package diffs, CI and effective private settings. Expect both packages to change. Check the one-time inbox search, subsequent normal windows, protected messages and final execution summaries. Never force a deletion for testing.

### Recovery changes before publication

At baseline `7050720`, only `main` existed remotely. No open issues or pull requests. Latest stable v1.1.1 matched the owner, tag and source pin. All three packages matched that tag. [Baseline CI](https://github.com/qayshp/gmail-cleanup-scripts/actions/runs/52662944956) passed. On Linux with Node 24.22.3 the commands above passed 35 tests before editing and 40 with the changes in this revision. A fresh reader reproduced 39 passes at [225fc61](https://github.com/qayshp/gmail-cleanup-scripts/actions/runs/52727203275) and identified a missing reset case. The additional test verifies that a valid companion deadline survives incomplete timing. Simulated failures covered retry timing, cooldowns, lock contention, persistent throttling, source checks and recovery. No live rate limit was induced.

The [scheduled retry](deployment.md#scheduled-rate-limits) replaces the diagnostics proposal below and fixes a false counter reset on lock contention. The archive summary identifies the daily scan so a release exercises a real archive update. Mail decisions, Spam and all manifests are unchanged. A private read-only comparison found padded subjects with the expected past and current label states. This cannot prove which execution handled them. The execution dashboard was inaccessible. Current installed hashes, triggers, scheduled results, `noticeDay` and `THROTTLED` remain unverified.

**Pending private access.** Verify the existing installation and latest time-driven summaries first, including the Pacific daily checkpoint, counter and effective settings. Compare the updater separately. Follow [manual updater maintenance](deployment.md#maintain-the-updater) before publishing an approved higher stable version. Confirm the exact candidate passed CI. Expect only archive in the change list. Leave deployment to the timer without editor retries. Require a time-driven `Verified` for that release, matching `INSTALLED` SHA and both hashes, cleared retry state, unchanged permissions and one hourly trigger per project. Check both mail previews and subsequent scheduled summaries including the next live daily scan. A clean install without throttling demonstrates unattended delivery only. Live retry recovery additionally requires a throttle followed by scheduled success.

## Release checkpoint · 2026-12-29 Pacific time

| Component | Evidence | Limits |
| --- | --- | --- |
| [v1.1.1](https://github.com/qayshp/gmail-cleanup-scripts/releases/tag/v1.1.1) · [60d238d](https://github.com/qayshp/gmail-cleanup-scripts/tree/60d238dc26b0455234ba12fa24b19c6405781d75) | Verified latest stable release, owner, source pin, lightweight tag and all four downloadable files. [Branch CI](https://github.com/qayshp/gmail-cleanup-scripts/actions/runs/52660082355) and [tag CI](https://github.com/qayshp/gmail-cleanup-scripts/actions/runs/52660386481) passed. | Only `archive/Code.gs` changed in the mail packages since v1.1.0. |
| [v1.1.0](https://github.com/qayshp/gmail-cleanup-scripts/releases/tag/v1.1.0) · [f1a0772](https://github.com/qayshp/gmail-cleanup-scripts/tree/f1a0772d1123f800c62bb3eabeabdac7630bd585) | The owner published this stable release. The source pin, lightweight tag and four public mail files matched the reviewed commit. [Branch CI](https://github.com/qayshp/gmail-cleanup-scripts/actions/runs/52635852978) and [tag CI](https://github.com/qayshp/gmail-cleanup-scripts/actions/runs/52636091152) passed. | Both mail projects changed only their `Code.gs` file. Neither manifest nor the updater changed from v1.0.1. |
| Offline verification | All 35 tests passed on Windows with Node.js 24.18.0 from clean checkouts and isolated exports of both tags. An independent reader reproduced the v1.1.0 tests and checked the handoff from the repository alone before publication. | The tests use simulated services. No real mailbox data is needed. |
| Private installation · v1.1.0 | Both Google package hashes matched v1.0.1 before deployment. Two scheduled checks deferred on GitHub rate limits. A third failed during repository verification. An editor retry of the existing `syncRelease` function installed both packages and logged `Verified v1.1.0`. | Manual retry through the updater. Trigger schedules and permissions were preserved. Completed can hide a deferral. Confirm the [final verification and installed revision](deployment.md#publish-an-update). |
| Scheduled mail runs · v1.1.0 | The time-driven archive job passed 30 checks and archived eligible mail. The Spam preview passed 61 simulated checks. The time-driven run passed the same checks and deleted the expected eligible set. A separate mailbox comparison confirmed that other messages remained in Spam. | One authorized installation. Keep the actual message details and logs private. See the class request exception below. |
| Private installation · v1.1.1 | After a rate limit, an editor retry of `syncRelease` updated only the archive project and logged `Verified v1.1.1`. The installed commit and both package hashes matched the release. Archive preview passed 30 checks. Each of the three projects retained one time-based Head trigger for its expected handler. | Both releases passed through the existing updater's checks. Neither demonstrated an unattended install. The updater source in Git remains identical to `cbfde00`. Its last independent installation comparison was on December 27. |

### Behavior and decisions

- [Archive changes](maintenance.md#archive-logic) cover a Sony sign-in request, Todoist new-device alerts, 24-hour visibility for eligible GitHub run failures and opt-in routine notices. A second GitHub search recovers failures after they age out of the recent-mail window. Conflicting actor headers previously let a bot header hide a human message. The regression test failed before the fix and passed afterward.
- [Spam timing](maintenance.md#choose-or-change-the-wait) remains seven unchanged days by default. First-scan deletion is a private opt-in for the same six patterns. The synthetic tests exercise both modes, including changes between reads. Neither preview nor a successful release demonstrates a live deletion.
- Read-only comparisons against authorized mailbox samples informed the rules. Only synthetic fixtures are checked in. Sender queries, snippets and timestamps can differ in a live installation. Validate both the search and the final decision.

**Patch for v1.1.1.** Raw Gmail subjects can pad a time or date with a second space. The message list collapsed those spaces, so a check based on the list missed the difference. A padded past request failed against v1.1.0. Normalizing whitespace only for class requests restored the expected matches in an authorized read-only comparison. A future class and a weekday mismatch stay visible. All 35 offline tests passed with the extended fixture. No Spam rule changed.

**Next check.** Inspect the first [scheduled archive summary](maintenance.md#read-an-execution) after Pacific midnight and confirm `noticeDay` advanced. Compare newly expired and future requests with permission. The daily scan had already run before the patch. Existing misses were archived individually, so they cannot demonstrate the patched scheduled path.

**Original proposal (implemented above).** Record which public request is rate-limited and the advertised retry time without logging URLs, raw headers or private settings. A successful manual sync can leave `THROTTLED` in place until the next successful scheduled run. Confirm it clears then. Keep the repository, release author and source checks intact.

To compare a fresh checkout, first fetch the earlier tags with the commands below. The first diff here should list only `archive/Code.gs` and `spam/Code.gs`. The second should show only the class whitespace fix. The final diff was empty at this historical checkpoint. The unreleased changes above affect archive and sync.

```sh
git fetch --no-tags origin refs/tags/v1.1.0:refs/tags/v1.1.0
git fetch --no-tags origin refs/tags/v1.1.1:refs/tags/v1.1.1
git diff --name-only v1.0.1 v1.1.0 -- archive spam sync
git diff v1.1.0 v1.1.1 -- archive spam sync
git diff --exit-code v1.1.1 origin/main -- archive spam sync
```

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

**For the next release**, compare both mail projects to the installed version, verify CI for the exact commit and follow the [protected Actions guide](actions.md#controlled-cutover). For installations using the [standalone updater](deployment.md#publish-an-update), check the time-driven execution for the final `Verified` line. Its changes list is written before any project update.

## What requires private access

Code review, documentation and [offline tests](../README.md#test-and-maintain) need no mailbox or special hardware. For a real installation, ask the owner to check [My Projects](https://script.google.com/home) in the trigger creator's account or provide a sanitized outcome. Keep IDs, properties, logs, message data and credentials private. See [data handling](../PRIVACY.md).

Compare the actual projects with their respective revisions. The standalone updater's `INSTALLED` record can be stale after Actions deploys. Verify the updater's own source and manifest separately using [the manual procedure](deployment.md#maintain-the-updater). For any change, follow the [contributor checklist](../AGENTS.md#before-handing-off).
