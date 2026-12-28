# Deploy from GitHub releases

Use this optional setup when you run **both** mail projects. A third, private Apps Script checks GitHub hourly. Publish a stable release to update the mail scripts. A commit, merge, tag alone, draft or prerelease won't start an update. The updater never updates itself.

> [!WARNING]
> Publishing a release can change the code that runs with full Gmail access, including permanent deletion. Use a public repository you own and control. If you are adopting someone else's code, make your own copy and review it first. Keep the Google projects private and restrict who can edit releases and tags. A matching release author and commit pin cannot protect against someone able to change both a tag and the release notes.

## Publish an update

1. Review changes to both mail projects since the installed commit. Run `node --test test/cleanup.test.mjs test/sync.test.mjs` on the exact revision. The updater does not run the tests. Check that any necessary private settings already exist in Google.
2. Push the reviewed commit. Copy its full lowercase SHA with `git rev-parse HEAD`. Create a **lightweight** tag pointing directly to that commit. Use a new, higher version such as `v1.0.1`. For example, run `git tag --no-sign v1.0.1 HEAD` followed by `git push origin refs/tags/v1.0.1`.
3. As the repository owner, [create a release](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository) for that tag. Include exactly one line like the following in the release notes, replacing the example with the real 40-character SHA. Use plain text without backticks or list markers.

   ```text
   Source: 0123456789abcdef0123456789abcdef01234567
   ```

4. Publish it as the latest stable release. This is the deployment decision. The updater checks only [GitHub's latest release](https://docs.github.com/en/rest/releases/releases#get-the-latest-release). It requires the expected public repository, owner and release author, an increasing release ID and version, and a matching tag. Immutable releases may omit the pin.
5. After the next successful hourly check, inspect **Executions** and `INSTALLED` in the updater. Confirm the tag and commit. Run `previewSync` to verify no changes remain. Inspect the next `archiveExpired` and `cleanSpam` executions separately. An update does not run either mail function.

## One-time setup

1. [Install both mail projects](../README.md#install-from-scratch) from a single reviewed commit, or [migrate an existing pair](maintenance.md#upgrade-an-existing-installation). Each project must contain exactly `Code.gs` and `appsscript.json`. Confirm both previews, Script Properties and hourly triggers. Preserve the checkpoints and seven-day timers. For a simple first run, publish that same commit as the first release using steps 1–4 above.
2. Create a dedicated [standard Google Cloud project](https://developers.google.com/apps-script/guides/cloud-platform-projects) and enable the [Apps Script API](https://developers.google.com/apps-script/api/how-tos/enable). Configure the [OAuth audience](https://support.google.com/cloud/answer/15549945) for your account. Personal mode, where available, is permanent and limits access to the creator. External testing grants for these permissions expire in seven days.
3. Create a third private [Apps Script project](https://script.google.com/home). In **Project Settings**, link only the updater to the new Cloud project by project number. Enable manifest visibility. Install [sync/appsscript.json](../sync/appsscript.json) and [sync/Code.gs](../sync/Code.gs) from the reviewed revision. Leave the two mail projects' Cloud settings alone.
4. Add the following **Script Properties** to the updater. Get the two public numeric IDs from the [GitHub repository response](https://docs.github.com/en/rest/repos/repos#get-a-repository) at `https://api.github.com/repos/OWNER/REPO`.

   | Key | Value |
   | --- | --- |
   | `REPOSITORY` | Exact `full_name`, for example `example-owner/mail-tools` |
   | `REPOSITORY_ID` | Decimal `id` |
   | `OWNER_ID` | Decimal `owner.id` |
   | `BASELINE_SHA` | Full SHA of the reviewed first release. The first sync rejects any other commit |
   | `ARCHIVE_SCRIPT_ID` | Script ID from the archive project's settings |
   | `SPAM_SCRIPT_ID` | Script ID from the spam project's settings |

5. Enable **Google Apps Script API** in [account settings](https://script.google.com/home/usersettings). This account-wide switch still requires each app to obtain authorization. Run `previewSync`. Review the requested permissions. The updater needs external requests and permission to edit **all** Apps Script projects accessible to the account. The code limits writes to the two configured IDs. It requests no Gmail scope.
6. Check the preview's version, commit and proposed changes. Expect an empty `changes` list when the installed revision matches the release. Run `syncRelease` once to verify and record the release. Then add one **Head** time-driven trigger for `syncRelease` every hour. Enable failure notifications and confirm its first scheduled execution.

The updater reads public GitHub data without authentication. It requests a generic user agent, but Google's [default request header](https://developers.google.com/apps-script/reference/url-fetch) includes the **updater's own script ID**. Assume GitHub can see that identifier in its request logs. The ID grants no access. The updater keeps both mail project IDs and Google's [short-lived authorization](https://developers.google.com/apps-script/reference/script/script-app#getOAuthToken()) confined to Google. No GitHub Actions secrets, OAuth downloads, mailbox exports or public web app are needed. Keep all project settings and logs private.

### Migrating private originals in place

For an existing pair with account values in source, you can perform the first code replacement with the updater. Privately back up and compare both projects with the reviewed release. Confirm the differences are intentional and add `OWNER_EMAIL` in both projects and `GITHUB_USERNAME` in archive before proceeding. Leave existing settings and timers intact.

Run `inspectBaseline` on the updater to read the hashes of the two reviewed originals. Paste the single JSON object into its private `MIGRATION_HASHES` property. Use this only on first installation. Run `previewSync` and verify the SHA and both intended changes before running `syncRelease`. A changed original will fail the hash check. After a successful read-back, the updater records `INSTALLED` and removes the migration property. Check both mail previews, existing state and trigger counts. For a fresh installation matching Git, omit the migration property entirely.

## What gets replaced

The hourly job checks the public [latest release link](https://docs.github.com/en/repositories/releasing-projects-on-github/linking-to-releases) first. If it points to the installed tag, the job does nothing. It never follows that redirect. Changes under the same tag cannot deploy. Use a new version for every update. A preview always runs the full checks, even for the installed tag.

Before writing, the updater verifies the release, repository and tag through the GitHub API. Source downloads go directly to `raw.githubusercontent.com` at the verified SHA. No GitHub request includes Google authorization. Google IP addresses share GitHub's anonymous quota. If a scheduled check hits a rate limit, it defers until the next hourly run. After two deferrals (`THROTTLED`), further consecutive rate limits surface as errors. A manual run reports the first failure. Never treat a deferred check as a completed deployment.

The updater downloads each mail project's two files at the selected commit. It checks the expected manifest, Gmail service, scopes and function names. It compares both live projects with the last verified hashes or initial baseline before writing either. It accepts an already updated project, normalizes line endings and trailing whitespace at the end of the source, and compares manifests structurally.

Google's [content update](https://developers.google.com/apps-script/api/reference/rest/v1/projects/updateContent) replaces the complete file set of a project. Its existing **Head** trigger uses the saved code on the next run. The updater leaves the mail projects' settings and triggers alone. Changes to `sync/` require a separate manual review and installation.

## Stop or recover

- **Pause deployment** by removing the updater's `syncRelease` trigger. Mail processing continues. For a bad release, also pause the affected mail triggers immediately. Permanent deletion cannot be reversed.
- **Unexpected live edits or files** stop deployment. Compare the live files privately with the installed and proposed commits. Preserve local changes privately, port intended edits to Git without account values, and restore the verified files before retrying. Do not clear `INSTALLED` to bypass a mismatch.
- **Partial update** is possible because Google writes each project separately. Check both projects, correct the failure, then run `previewSync` and retry the same release. The updater skips files already at the desired revision and records `INSTALLED` only after success.
- **Rollback** by reverting the change in Git and publishing a higher version. Run `previewSync`, then `syncRelease` if the timer is paused. Verify the mail previews before restarting any stopped triggers. Moving an old tag or marking an older release latest will fail.
- **Uninstall** by removing the updater trigger and revoking the updater's access in [Google Account connections](https://myaccount.google.com/connections). Check for other API users before turning off the account-wide switch.
