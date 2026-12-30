# Deploy from GitHub releases

For the protected [GitHub Actions deployment](actions.md), use its cutover and verification procedure. The instructions below describe the original Apps Script writer. Never enable both writers together.

Use this optional setup when you run **both** mail projects. A third, private Apps Script checks GitHub hourly. Publish a stable release to update the mail scripts. A commit, merge, tag alone, draft or prerelease won't start an update. The updater never updates itself.

Check [the tested revisions](status.md) first. Pick the mail release and updater revision separately. The controller keeps the broad project-edit permission inside Google. A change to the release checks themselves requires a separate manual review.

> [!WARNING]
> Publishing a release can change the code that runs with full Gmail access, including permanent deletion. Use a public repository you own and control. If you are adopting someone else's code, make your own copy and review it first. Keep the Google projects private and restrict who can edit releases and tags. A matching release author and commit pin cannot protect against someone able to change both a tag and the release notes.

## Publish an update

1. Review changes to both mail projects since the installed commit. Run [both offline suites](../README.md#test-and-maintain) on the exact revision in a clean working tree. The updater does not run the tests. Check that any necessary private settings already exist in Google.
2. Push the reviewed commit. Copy its full lowercase SHA with `git rev-parse HEAD`. Check that **Offline tests** passed for that exact commit in **Actions**. The release publisher checks CI manually. The Google updater has no CI check. Create a **lightweight** tag pointing directly to that commit. Use a new, higher version. For example, if the latest is `v1.1.0` and the new tag is unused, run `git tag --no-sign v1.1.1 HEAD` followed by `git push origin refs/tags/v1.1.1`.
3. As the repository owner, [create a release](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository) for that tag. Include exactly one line like the following in the release notes, replacing the example with the real 40-character SHA. Use plain text without backticks or list markers.

   ```text
   Source: 0123456789abcdef0123456789abcdef01234567
   ```

4. Publish it as the latest stable release. This is the deployment decision. The updater checks only [GitHub's latest release](https://docs.github.com/en/rest/releases/releases#get-the-latest-release). It requires the expected public repository, owner and release author, an increasing release ID and version, and a matching tag. Immutable releases may omit the pin. A newer release can supersede an uninstalled one, so include all required changes and avoid depending on an intermediate run.
5. After the next successful hourly check, inspect **Executions** and `INSTALLED` in the updater. Confirm the tag and commit. Run `previewSync` to verify no changes remain. Inspect the next `archiveExpired` and `cleanSpam` executions separately. An update does not run either mail function.

**Upgrading from v1.0.x.** The two manifests and updater are unchanged in v1.1.0. Check for an existing [Routine notices label](maintenance.md#optional-routine-notices) and [Spam mode](maintenance.md#choose-or-change-the-wait) before release. Either can activate a rule on the next scan. A clean installation retains the seven-day wait and skips optional notices. Rolling back the source leaves both controls in place for a later upgrade.

## One-time setup

1. Choose the **latest stable release in your own repository**. If none exists, follow steps 1–4 of [Publish an update](#publish-an-update) before the first preview. A branch or tag alone is insufficient. Choose one installation path.
   - **Fresh installation.** [Install both mail projects](../README.md#install-from-scratch) from that release. Each must contain exactly `Code.gs` and `appsscript.json`. Confirm both previews, Script Properties and hourly triggers.
   - **Existing installation.** [Upgrade manually](maintenance.md#upgrade-an-existing-installation) to that release, or use [in-place migration](#migrating-private-originals-in-place) for reviewed private originals. Preserve checkpoints and seven-day timers.
2. Create a dedicated [standard Google Cloud project](https://developers.google.com/apps-script/guides/cloud-platform-projects) and enable the [Apps Script API](https://developers.google.com/apps-script/api/how-tos/enable). Configure the [OAuth audience](https://support.google.com/cloud/answer/15549945) for your account. Personal mode, where available, is permanent and limits access to the creator. External testing grants for these permissions expire in seven days.
3. Create a third private [Apps Script project](https://script.google.com/home), for example **Gmail Script Sync**. In **Project Settings**, link only the updater to the new Cloud project by project number. Enable manifest visibility. Install [sync/appsscript.json](../sync/appsscript.json) and [sync/Code.gs](../sync/Code.gs) from the reviewed updater revision. Leave the two mail projects' Cloud settings alone.
4. Add the following **Script Properties** to the updater. Get the two public numeric IDs from the [GitHub repository response](https://docs.github.com/en/rest/repos/repos#get-a-repository) at `https://api.github.com/repos/OWNER/REPO`.

   | Key | Value |
   | --- | --- |
   | `REPOSITORY` | Exact `full_name`, for example `example-owner/mail-tools` |
   | `REPOSITORY_ID` | Decimal `id` |
   | `OWNER_ID` | Decimal `owner.id` |
   | `BASELINE_SHA` | Full lowercase SHA of the reviewed latest release at first sync. Leave it unchanged after installation |
   | `ARCHIVE_SCRIPT_ID` | Script ID from the archive project's settings |
   | `SPAM_SCRIPT_ID` | Script ID from the spam project's settings |

5. Enable **Google Apps Script API** in [account settings](https://script.google.com/home/usersettings). This account-wide switch still requires each app to obtain authorization. For in-place migration, run `inspectBaseline` and set the migration property as described below before running `previewSync`. Otherwise start with `previewSync`. Review the requested permissions. The updater needs external requests and permission to edit **all** Apps Script projects accessible to the account. The code limits writes to the two configured IDs. It requests no Gmail scope.
6. Check the preview's version, commit and proposed changes. Expect an empty `changes` list when the installed revision matches the release. Run `syncRelease` once to verify and record the release. Then add one **Head** time-driven trigger for `syncRelease` every hour. Enable failure notifications and confirm its first scheduled execution.

The updater reads public GitHub data without authentication. It requests a generic user agent, but Google's [default request header](https://developers.google.com/apps-script/reference/url-fetch) includes the **updater's own script ID**. Assume GitHub can see that identifier in its request logs. The ID grants no access. The updater keeps both mail project IDs and Google's [short-lived authorization](https://developers.google.com/apps-script/reference/script/script-app#getOAuthToken()) confined to Google. No GitHub Actions secrets, OAuth downloads, mailbox exports or public web app are needed. Keep all project settings and logs private.

**Consent setup observed in December 2026.** Personal mode offered only a new project during setup. The existing dedicated Cloud project used an External consent screen named **Mail Script Sync** in Production. Google enabled publication once the project homepage, [privacy notice](../PRIVACY.md) and corresponding domain were registered under Branding. This consent setting leaves the Apps Script project private. A user reaching the consent screen may see its support address. Use your own project details, check the developer and permissions, and review Google's terms before authorizing. No standalone OAuth credential file was needed.

### Migrating private originals in place

For an existing pair with account values in source, you can perform the first code replacement with the updater. Privately back up and compare both projects with the reviewed release. Confirm the differences are intentional and add `OWNER_EMAIL` in both projects and `GITHUB_USERNAME` in archive before proceeding. Leave existing settings and timers intact.

Run `inspectBaseline` on the updater to read the hashes of the two reviewed originals. Paste the single JSON object into its private `MIGRATION_HASHES` property. Use this only on first installation. Run `previewSync` and verify the SHA and both intended changes before running `syncRelease`. A changed original will fail the hash check. After a successful read-back, the updater records `INSTALLED` and removes the migration property. Check both mail previews, existing state and trigger counts. For a fresh installation matching Git, omit the migration property entirely.

## What gets replaced

After installation the hourly job checks the public [latest release link](https://docs.github.com/en/repositories/releasing-projects-on-github/linking-to-releases) first. If it points to the installed tag, the job does nothing. It never follows that redirect. Changes under the same tag cannot deploy. Use a new version for every update. A preview bypasses this shortcut, even for the installed tag.

Before writing, the updater verifies the release, repository and tag through the GitHub API. Source downloads go directly to `raw.githubusercontent.com` at the verified SHA. No GitHub request includes Google authorization. [GitHub limits anonymous REST requests](https://docs.github.com/en/rest/using-the-rest-api/rate-limits-for-the-rest-api) to 60 per hour per IP. Other callers can consume that quota on shared Google addresses. The three metadata reads verify distinct facts. Caching a prior owner check, following a redirect to code or using a branch would weaken those guarantees.

### Scheduled rate limits

The revised updater logs the public request stage (release, repository, tag or source), HTTP status and UTC retry time when known. A 429 or a 403 with exhausted quota or Retry-After qualifies. Other 403 responses fail immediately. For an exhausted quota wait for the reset time, honoring any longer Retry-After. For a 429 without timing or an exhausted-quota signal, allow one minute. Add one second for clock boundaries. Invalid timing or a missing primary reset disables the inline retry. A valid companion deadline still sets a minimum cooldown.

One scheduled execution can repeat **one failed public read** if the wait ends within its first two minutes. This leaves roughly four minutes of the [six-minute runtime](https://developers.google.com/apps-script/guides/services/quotas) for the remaining checks and writes. No private write is retried by this mechanism. Longer or repeated limits defer to the hourly trigger. A known deadline is stored as epoch milliseconds in `RETRY_AT`. Checks before it skip network access. The following eligible trigger starts verification from scratch. Shared quota can still be exhausted then.

After two deferred attempts (`THROTTLED`), a further rate-limited attempt surfaces an error. Busy locks and cooldown skips leave the count unchanged. A successful scheduled check, including an idle check, clears both properties. Manual checks respect saved cooldowns and report failures without sleeping or changing retry state. Require the final `Verified` line and matching installation record for a new deployment. A warning can precede successful recovery in the same execution.

The updater downloads each mail project's two files at the selected commit. It checks the expected manifest, Gmail service, scopes and function names. It compares both live projects with the last verified hashes or initial baseline before writing either. It accepts an already updated project, normalizes line endings and trailing whitespace at the end of the source, and compares manifests structurally.

Google's [content update](https://developers.google.com/apps-script/api/reference/rest/v1/projects/updateContent) replaces the complete file set of a project. Its existing **Head** trigger uses the saved code on the next run. The updater leaves the mail projects' settings and triggers alone. An extra live file blocks the update. Extra Git files are ignored because the updater requests only the two named paths per project. Keep all required logic in those files.

## Maintain the updater

The original updater fetched every file through the REST API. Anonymous quota failures interrupted checks before any writes. Revision `892b31a` moved source reads to commit-pinned raw URLs and deferred scheduled rate limits. Even an idle API request hit the limit. Revision `cbfde00` added the latest-link check above. This optimization can only skip work. Never use its redirect to select code.

1. Compare the actual updater source and manifest privately with the intended revision. Check [the updater tests](../test/sync.test.mjs), allowed destinations, authorization headers, both target manifests and release checks. Record the current revision and back up both files privately. The updater cannot verify its own installation.
2. With the owner's authorization, pause only the updater trigger and wait for active updates to finish. Replace both updater files from the same reviewed commit. Retain the existing properties, including `BASELINE_SHA` and `INSTALLED`. Never reset them for a routine upgrade.
3. Check `previewSync` against the expected tag and SHA. Resolve any unexpected changes before resuming. A new release may already be pending. Restoring the trigger can install it. Verify one hourly `syncRelease` trigger and its next [execution outcome](maintenance.md#read-an-execution). Record the updater commit privately. To undo an updater change, restore its saved files and repeat these checks.

## Stop or recover

- **Pause deployment** by removing the updater's `syncRelease` trigger. Mail processing continues. For a bad release, also pause the affected mail triggers immediately. Permanent deletion cannot be reversed.
- **Unexpected live edits or files** stop deployment. Compare the live files privately with the installed and proposed commits. Preserve local changes privately, port intended edits to Git without account values, and restore the verified files before retrying. Do not clear `INSTALLED` to bypass a mismatch.
- **Partial update** is possible because Google writes each project separately. Check both projects, correct the failure, then run `previewSync` and retry the same release. The updater skips files already at the desired revision and records `INSTALLED` only after success.
- **Rollback** by reverting the change in Git and publishing a higher version. Run `previewSync`, then `syncRelease` if the timer is paused. Verify the mail previews before restarting any stopped triggers. Moving an old tag or marking an older release latest will fail.
- **Uninstall** by removing the updater trigger and revoking the updater's access in [Google Account connections](https://myaccount.google.com/connections). Check for other API users before turning off the account-wide switch.
