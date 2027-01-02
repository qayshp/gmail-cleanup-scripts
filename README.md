# Gmail cleanup scripts

Keep a verification code in the inbox while it is useful. Keep a human reply in a GitHub thread even when a bot replies in the same thread. Archive routine notices when they expire and remove six specific scam campaigns already in Spam.

These are **two independent, private Google Apps Script projects**. Install either one or both. Each runs on Google's hourly timer and uses the advanced Gmail service. No AI subscription, mail forwarding, external server, or local scheduler is involved.

| Project | What it changes | Gmail permission |
| --- | --- | --- |
| [Gmail Delayed Archive](archive/Code.gs) | Archives individual messages and adds a recovery label. Preserves the read state. | `gmail.modify` |
| [Gmail Spam Cleanup](spam/Code.gs) | Permanently deletes individual messages directly from Spam after final checks. Defaults to seven unchanged days. | Full Gmail access |

For the protected GitHub Actions path, follow [OAuth setup and controlled cutover](docs/actions.md). Keep the old updater installed and pause its trigger before the first Actions release.

An [optional third project](docs/deployment.md) updates both mail projects from stable GitHub releases published by the repository owner. Ordinary pushes and pull requests leave the installed scripts alone. The updater itself is maintained manually. To enable [scheduled rate-limit recovery](docs/deployment.md#scheduled-rate-limits) on an older installation, [upgrade the updater](docs/deployment.md#maintain-the-updater) separately.

> [!WARNING]
> The spam project is optional. **Deletion is permanent and bypasses Trash.** First-scan mode can delete a new match on the very next hourly run. Other mail stays subject to Gmail's normal 30-day Spam retention. Start with `preview` in each project.

## Where to start

| Goal | Read first |
| --- | --- |
| Set up a private copy | [Install from scratch](#install-from-scratch) |
| Resume development or check what shipped | [Status, evidence and next steps](docs/status.md) → [Contributor and agent guidance](AGENTS.md) |
| Investigate a missed message or restore mail | [Archive rules](docs/maintenance.md#archive-logic) · [Spam checks](docs/maintenance.md#spam-logic) · [Reading execution results](docs/maintenance.md#read-an-execution) |
| Review a release or recover a deployment | [Actions review and verification](docs/actions.md#review-a-production-deployment) · [Standalone release guide](docs/deployment.md) · [Stop or recover](docs/deployment.md#stop-or-recover) |
| Understand data access | [Privacy notice](PRIVACY.md) |

## What the hourly runs do

| Mail | Earliest action |
| --- | --- |
| Recognized incident warnings in code messages, forwarded texts and sign-in notices | Leave in the inbox |
| Recognized codes and sign-in links, including supported Google Voice forwards and Sony passkey sign-in requests, plus ten-minute Colgate data downloads | Archive at 24 hours |
| Recognized routine sign-in notices, including Todoist new-device notices | Archive at 72 hours |
| Mail from `notifications@github.com` whose `X-GitHub-Sender` is your login or a recognized `[bot]` handle | Archive at 24 hours for recognized run failures, otherwise on the next matching scan |
| Mail from that address with any other or missing actor | Leave in the inbox |
| Optional · Seattle City Light peak usage and USPS daily digest or delivery | Archive at 48 hours |
| Optional · Selected purchase, expense and deposit confirmations | Archive at 72 hours |
| Optional · The Source progress and attendance reports, Facebook close-friend activity and selected two-day subscription reminders | Archive at 7 days |
| Optional · Google daily agenda and Metro single-trip cancellations or restorations | Archive the next Pacific calendar day |
| Optional · CorePower substitute requests | Archive the day after the **class date** in Pacific time |
| [Six specific scam campaigns](docs/maintenance.md#the-six-campaigns) already in Spam | Delete after 168 unchanged hours from first observation by default, or on the first eligible scan if explicitly enabled |

Times are thresholds. The [archive searches](docs/maintenance.md#archive-logic) use moving windows and can miss older mail or unfamiliar wording. The optional notices require specific sender and subject pairs. A person using AI under their own GitHub account is still identified by their account name. General newsletters, promotions and false-positive reviews stay manual.

**Keep an inbox message** by starring it. To restore an archived message, use **Move to Inbox** and leave its cleanup label attached. **Rescue legitimate mail from Spam** with Gmail's **Not spam** action as soon as possible. A star or custom label blocks this script's deletion if present at the final check. Gmail's own Spam expiration still applies.

## Install from scratch

Use a computer and sign in to the intended Gmail account. For a reproducible setup, open both files from the same Git commit. Use the **Raw** view to copy each entire file.

### 1. Choose one project

| Setting | Archive | Spam |
| --- | --- | --- |
| Suggested project name | Gmail Delayed Archive | Gmail Spam Cleanup |
| Source | [archive/Code.gs](archive/Code.gs) | [spam/Code.gs](spam/Code.gs) |
| Manifest | [archive/appsscript.json](archive/appsscript.json) | [spam/appsscript.json](spam/appsscript.json) |
| Script Properties | `OWNER_EMAIL`, `GITHUB_USERNAME` | `OWNER_EMAIL` and optional `SPAM_MODE` |
| Scheduled function | `archiveExpired` | `cleanSpam` |

For the archive project only, first create these exact nested labels in Gmail. Create the parent **Cleanup**, nest **Automated** under it, then create the two children under **Automated**.

- `Cleanup/Automated/Expired codes and sign-ins`
- `Cleanup/Automated/GitHub automation`

To enable all five **optional** notice groups in the table, also create `Cleanup/Automated/Routine notices`. This label both enables the rules and identifies archived notices. On an existing installation the next run can archive older notices, including requests for past classes and a one-time check for older Colgate downloads, close-friend activity and subscription reminders. Review the [search windows](docs/maintenance.md#archive-logic) before opting in.

### 2. Create and configure the private project

1. Open [Apps Script](https://script.google.com/home), click **New project**, and rename it using the table. Keep it private. Anyone who can edit its code could change what your authorized timer runs.
2. Under **Project Settings**, enable **Show “appsscript.json” manifest file in editor**. In **Script Properties**, choose **Add script property** and enter the values below. Click **Save script properties**.
   - **OWNER_EMAIL** is your primary Gmail address, such as `tester@example.com`. Use the address returned by Gmail for your account. An alias can fail the account check.
   - **GITHUB_USERNAME** is your GitHub login without the leading `@`, such as `example-owner`. The spam script does not need it.
   - **SPAM_MODE** applies only to Spam. Leave it unset or use `SEVEN_DAYS` for the default. Choose `FIRST_SCAN` only after reviewing [the six campaigns and safeguards](docs/maintenance.md#spam-logic). This removes the wait for both new and pending matches. Check the property even if the project's name still says “Seven Days”.
3. In **Editor**, replace the complete contents of `appsscript.json` with the chosen manifest and save. The manifest enables Gmail v1, V8, and the project's single OAuth scope. It defaults to Pacific time. For a standard Cloud project you manage yourself, also [enable the Gmail API](https://developers.google.com/apps-script/guides/services/advanced). The default Apps Script Cloud project handles this automatically.
4. Replace the starter `Code.gs` with the corresponding source and save. Confirm **Gmail** appears under **Services**. Keep the two projects separate so the archive script never needs the permanent-deletion permission.

### 3. Preview and activate

1. Select **preview** in the function menu and click **Run**. Review the Google account, developer, and requested permission. Google may show an unverified-app warning for a personal script. Continue only if you have reviewed the source and recognize the project and owner.
2. Check the **Execution log** for the built-in checks, a summary with `live: false`, and **Execution completed**. Preview reads real mail and makes no mailbox or timer-state changes. It reports counts, so inspect your inbox or Spam manually if you need to review the actual messages.
3. Check the Spam summary's `mode` and `due` count. A new seven-day installation will have no mature timers. In first-scan mode even the first live run can permanently delete mail. Leave the trigger off until you accept the results. Testing requires only the preview.
4. Open **Triggers → Add Trigger**. Select the scheduled function, **Head → Time-driven → Hour timer → Every hour**. Choose a failure notification frequency, save, and confirm a single time-based trigger. No web app deployment is required.
5. Check **Executions** after the first scheduled run. Verify the correct time-driven function and a fresh [summary](docs/maintenance.md#read-an-execution) with `live: true`. Repeat these instructions in a separate new project if you want the other automation.

## Test and maintain

Use a full clone with Git history, Python 3.10+ and Node.js 24 from the repository root. There is no build or package installation. The tests use synthetic messages, a fake clock and in-memory services. They use local loopback for the simulated OAuth callback and need no external services or credentials.

```sh
node --test test/cleanup.test.mjs test/sync.test.mjs test/deploy.test.mjs
python3 -B -m unittest discover -s test -p setup_test.py
```

The [GitHub Actions workflow](.github/workflows/test.yml) runs the same commands on pushes and pull requests using Node.js 24 on Linux. It has read-only repository access, no Google credentials and no deployment step. [Check the results](https://github.com/qayshp/gmail-cleanup-scripts/actions/workflows/test.yml) for the exact commit before publishing a release.

For a rule change, add a matching example and a near miss, run all suites and update the relevant guide in the same change. See [AGENTS.md](AGENTS.md) for shared review and deployment rules. The offline tests check the generated queries but cannot validate Gmail search results or live authorization.

## Google references

- [Gmail scopes and permanent deletion](https://developers.google.com/workspace/gmail/api/auth/scopes) · [Single-message deletion](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/delete) · [Gmail Spam retention](https://support.google.com/mail/answer/7015314)
- [Advanced services and method naming](https://developers.google.com/apps-script/guides/services/advanced) · [Script Properties](https://developers.google.com/apps-script/guides/properties) · [Installable triggers](https://developers.google.com/apps-script/guides/triggers/installable)
