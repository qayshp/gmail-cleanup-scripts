# Deploy the mail scripts with GitHub Actions

The [Mail release workflow](../.github/workflows/deploy.yml) runs reviewed code from `main`. Only a pinned, owner-published stable release can supply mail files. The existing [Apps Script updater](deployment.md) remains available. Use **one active writer**. Even a release waiting for GitHub approval could be installed independently by the old hourly trigger.

## One-time setup on your computer

Use a full Git clone, Python 3.10+ and the [GitHub CLI](https://cli.github.com/). Use a trusted personal computer with a browser. Never paste OAuth JSON, codes, script IDs or tokens into chat, a workflow input or a commit. Review [setup.py](../deploy/setup.py), [the runner](../deploy/release.mjs), the workflow and the [privacy trade-off](../PRIVACY.md#github-actions) before granting access.

1. Authenticate GitHub CLI as the repository owner. Run `gh auth status` and, if needed, `gh auth login --web`. Use a fresh folder for these commands. On Windows substitute `py -3` for `python3`.

   ```sh
   gh repo clone qayshp/gmail-cleanup-scripts
   cd gmail-cleanup-scripts
   python3 deploy/setup.py --environment-only
   ```

   The helper checks the numeric owner and repository IDs, creates `production` if absent and verifies its sole required reviewer and single allowed branch. It leaves existing rules alone. If creation is incomplete, open [Environments](https://github.com/qayshp/gmail-cleanup-scripts/settings/environments) and configure **production** manually. Require **qayshp** as reviewer, permit self-review for this single-owner installation, and allow only the **branch** `main` under Selected branches and tags. Disable administrator bypass in the UI if offered. Run the check again. The API check covers reviewer and branch rules only.

2. In [Google Cloud](https://console.cloud.google.com/), select a standard project you control, preferably the one configured for the existing updater. Confirm [Apps Script API](https://console.cloud.google.com/apis/library/script.googleapis.com) is enabled and verify [account access](https://script.google.com/home/usersettings) for the trigger owner. Account access is a broad switch. Review [Google's explanation](https://developers.google.com/apps-script/api/how-tos/enable) before changing it.
3. In **Google Auth Platform**, configure Branding and Audience if needed. Use personal use where offered. For External testing add the trigger owner as a test user. Testing grants can expire after seven days. Review [refresh token expiration](https://developers.google.com/identity/protocols/oauth2#expiration) before relying on unattended deployment. Under Data Access use only `https://www.googleapis.com/auth/script.projects` and `https://www.googleapis.com/auth/script.processes`. Neither grants a direct Gmail API scope. The project editing scope is powerful.
4. Under [Clients](https://console.cloud.google.com/auth/clients), choose Create client → **Desktop app**. Download the JSON to a private folder outside Git. Use a dedicated client to isolate rotation. Copy each mail project's **Script ID** from Apps Script → Project Settings when prompted. Keep archive and Spam in the correct order. Do not enter the updater ID or a deployment ID.
5. Run the helper with the path to your downloaded file.

   ```sh
   python3 deploy/setup.py "/path/outside/repository/client_secret.json"
   ```

   Enter the IDs at the hidden prompts. Sign in as the mail trigger owner in the browser that opens. Check the requested scopes. The [desktop OAuth flow](https://developers.google.com/identity/protocols/oauth2/native-app) uses a temporary loopback listener, state and PKCE. It times out after five minutes. The helper sends values through standard input to [gh secret set](https://cli.github.com/manual/gh_secret_set) and checks the five environment secret names. No access token or refresh token is written to a local file by the helper. Check [environment settings](https://github.com/qayshp/gmail-cleanup-scripts/settings/environments). If interrupted, inspect partial uploads before retrying. The helper refuses to replace existing secrets. Remove only confirmed incomplete entries after review. Rotate by disabling automation, revoking the old grant, removing its five entries and repeating setup.
6. In [Mail release](https://github.com/qayshp/gmail-cleanup-scripts/actions/workflows/deploy.yml) choose **Run workflow → main → preview**. Approve the protected job after checking the commit and mode. Leave the updater running during preview. Expect `v1.1.1 Preview only no changes` at the initial checkpoint. Preview checks the installed pair and recent time-driven processes without writing scripts, running mail functions or marking a release verified. Investigate any unexpected content or missing run first.

## Controlled cutover

1. Verify one active hourly trigger per project, private settings, latest execution summaries and both live revisions. Back up the updater files and its private installation record securely. Pause only its `syncRelease` trigger, wait for outstanding runs and retain the updater project, stored properties and both mail triggers. This may shift the updater schedule when restored.
2. Only after confirming the pause, set the **production environment variable** `UPDATER_PAUSED=yes`. This is an operator assertion. GitHub cannot inspect that trigger. Enable polling with the **repository Actions variable** `MAIL_AUTO=yes`. To stop polling remove this variable and cancel any pending approvals or jobs. Keep the pause assertion unset when the legacy updater is active.
3. Follow the [publication checks](deployment.md#publish-an-update) with the specific SHA in [the ordered plan](../deploy/release.mjs), never the current branch tip by default. Verify exact push CI, a new lightweight tag, stable owner publication, latest designation and the single `Source: <full SHA>` line. Use the approved v1.1.2 commit first. Its expected change is archive only. Keep v1.1.3 unpublished until v1.1.2 passes every check. Expect both filesets for v1.1.3. Add future pins in a separate reviewed main commit after the candidate exists and before publication.
4. Push events only check public release metadata. Scheduled discovery runs at minutes 17 and 47 UTC when enabled. GitHub may delay it. Review the protected job before approval. Confirm the expected release, workflow commit and package diffs. No editor sync or manual mail run is necessary. A manual dispatch with **deploy** reconciles the same approved latest tag only. Use it for recovery, never as evidence of an unattended test.
5. The job uses authenticated GitHub reads, validates release and predecessor, increasing version and ID, repository and author IDs, CI, tag and source, then reads both live projects. Only predecessor or desired files pass. It checks live content again before each complete project write, verifies read-back and then waits up to 85 polls for fresh completed `TIME_DRIVEN` executions of both expected handlers. Google access tokens refresh during the wait. It rechecks both projects and the release before recording a public `mail/verified` commit status in a separate job without Google credentials. A previous status suppresses scheduled repeats. Do not reuse a commit for another release.
6. [Process metadata](https://developers.google.com/apps-script/api/reference/rest/v1/processes/listScriptProcesses) cannot prove that the mail jobs processed messages, identify a skipped lock, inspect private properties or confirm live trigger counts. Check [summaries](maintenance.md#read-an-execution), effective Spam mode, private checkpoints and mail previews separately. The old updater's `INSTALLED` and `THROTTLED` remain independent.

## Failure and fallback

A failed run can leave one project updated. Stop polling, inspect both projects and preserve local edits. Do not publish another version until reconciled. A retry accepts the exact desired state and skips completed writes. A missing status after verified writes can require another full observation window. Do not bypass a mismatch by changing the baseline. A later release needs the preceding verified status. Roll back with a higher approved release.

To return to the retained updater, stop Actions and wait for any active job. Unset the pause assertion. Compare both live packages with its recorded hashes and the latest stable release. Run `previewSync` and resolve drift first. Restore a single hourly updater trigger only when safe. Its next successful sync can adopt already-current files. Keep the project until both deployments and scheduled mail outcomes have been independently verified.
