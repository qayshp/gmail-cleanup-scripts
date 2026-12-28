# Gmail cleanup scripts

Keep a verification code in the inbox while it is useful. Keep a human reply in a GitHub thread even when a bot replies in the same thread. Give a short list of recurring scam messages seven full days in Spam before removing them.

These are **two independent, private Google Apps Script projects**. Install either one or both. Each runs on Google's hourly timer and uses the advanced Gmail service. No AI subscription, mail forwarding, external server, or local scheduler is involved.

| Project | What it changes | Gmail permission |
| --- | --- | --- |
| [Gmail Delayed Archive](archive/Code.gs) | Archives individual messages and adds a recovery label. Preserves the read state. | `gmail.modify` |
| [Gmail Spam Cleanup - Seven Days](spam/Code.gs) | Permanently deletes individual messages from Spam after the waiting period and final checks. | Full Gmail access |

An [optional third project](docs/deployment.md) updates both mail projects from stable GitHub releases published by the repository owner. Ordinary pushes and pull requests leave the installed scripts alone. The updater itself is maintained manually.

> [!WARNING]
> The spam project is optional. A match deleted on day seven is **gone immediately**. There is no copy in Trash and no additional recovery period. Gmail normally deletes other mail in Spam after 30 days. Start with `preview` in each project.

## Where to start

| Goal | Read first |
| --- | --- |
| Set up a private copy | [Install from scratch](#install-from-scratch) |
| Resume development or check what shipped | [Status, evidence and next steps](docs/status.md) → [Contributor and agent guidance](AGENTS.md) |
| Investigate a missed message or restore mail | [Archive rules](docs/maintenance.md#archive-logic) · [Spam checks](docs/maintenance.md#spam-logic) · [Reading execution results](docs/maintenance.md#read-an-execution) |
| Review a release or recover a deployment | [Release guide](docs/deployment.md) · [Stop or recover](docs/deployment.md#stop-or-recover) |
| Understand data access | [Privacy notice](PRIVACY.md) |

## What the hourly runs do

| Mail | Earliest action |
| --- | --- |
| Recognized incident warnings in code messages, forwarded texts and sign-in notices | Leave in the inbox |
| Recognized verification codes, including supported Google Voice forwards and sign-in links | Archive at 24 hours |
| Recognized routine sign-in notices | Archive at 72 hours |
| Mail from `notifications@github.com` whose `X-GitHub-Sender` is your login or a recognized `[bot]` handle | Archive on the next matching scan |
| Mail from that address with any other or missing actor | Leave in the inbox |
| Six specific scam templates already in Spam | Delete after at least 168 unchanged hours from first observation |

Times are thresholds. The [archive searches](docs/maintenance.md#archive-logic) use moving windows and can miss older mail or unfamiliar wording. GitHub notifications follow the sender rules alone, even if an issue title looks like a security warning. A person using AI under their own account is still identified by their account name. General newsletters, promotions, transaction alerts and false-positive reviews are outside these scripts.

**Keep an inbox message** by starring it. To restore an archived message, use **Move to Inbox** and leave its cleanup label attached. **Rescue legitimate mail from Spam** with Gmail's **Not spam** action before the deadline. A star or custom label also blocks this script's deletion, but it does not stop Gmail's own Spam expiration.

## Install from scratch

Use a computer and sign in to the intended Gmail account. For a reproducible setup, open both files from the same Git commit. Use the **Raw** view to copy each entire file.

### 1. Choose one project

| Setting | Archive | Spam |
| --- | --- | --- |
| Suggested project name | Gmail Delayed Archive | Gmail Spam Cleanup - Seven Days |
| Source | [archive/Code.gs](archive/Code.gs) | [spam/Code.gs](spam/Code.gs) |
| Manifest | [archive/appsscript.json](archive/appsscript.json) | [spam/appsscript.json](spam/appsscript.json) |
| Script Properties | `OWNER_EMAIL`, `GITHUB_USERNAME` | `OWNER_EMAIL` |
| Scheduled function | `archiveExpired` | `cleanSpam` |

For the archive project only, first create these exact nested labels in Gmail. Create the parent **Cleanup**, nest **Automated** under it, then create the two children under **Automated**.

- `Cleanup/Automated/Expired codes and sign-ins`
- `Cleanup/Automated/GitHub automation`

### 2. Create and configure the private project

1. Open [Apps Script](https://script.google.com/home), click **New project**, and rename it using the table. Keep it private. Anyone who can edit its code could change what your authorized timer runs.
2. Under **Project Settings**, enable **Show “appsscript.json” manifest file in editor**. In **Script Properties**, choose **Add script property** and enter the values below. Click **Save script properties**.
   - **OWNER_EMAIL** is your primary Gmail address, such as `tester@example.com`. Use the address returned by Gmail for your account. An alias can fail the account check.
   - **GITHUB_USERNAME** is your GitHub login without the leading `@`, such as `example-owner`. The spam script does not need it.
3. In **Editor**, replace the complete contents of `appsscript.json` with the chosen manifest and save. The manifest enables Gmail v1, V8, and the project's single OAuth scope. It defaults to Pacific time. For a standard Cloud project you manage yourself, also [enable the Gmail API](https://developers.google.com/apps-script/guides/services/advanced). The default Apps Script Cloud project handles this automatically.
4. Replace the starter `Code.gs` with the corresponding source and save. Confirm **Gmail** appears under **Services**. Keep the two projects separate so the archive script never needs the permanent-deletion permission.

### 3. Preview and activate

1. Select **preview** in the function menu and click **Run**. Review the Google account, developer, and requested permission. Google may show an unverified-app warning for a personal script. Continue only if you have reviewed the source and recognize the project and owner.
2. Check the **Execution log** for the built-in checks, a summary with `live: false`, and **Execution completed**. Preview reads real mail and makes no mailbox or timer-state changes. It reports counts, so inspect your inbox or Spam manually if you need to review the actual messages.
3. After reviewing the results, run the scheduled function from the table once. The archive function can move eligible mail immediately. The first live spam scan starts new timers. A preview never starts a timer.
4. Open **Triggers → Add Trigger**. Select the scheduled function, **Head → Time-driven → Hour timer → Every hour**. Choose a failure notification frequency, save, and confirm a single time-based trigger. No web app deployment is required.
5. Check **Executions** after the first scheduled run. Verify the correct time-driven function and a fresh [summary](docs/maintenance.md#read-an-execution) with `live: true`. Repeat these instructions in a separate new project if you want the other automation.

## Test and maintain

Use Node.js 20 or later from the repository root. There is no build or package installation. The tests use synthetic messages, a fake clock and in-memory services. They need no network or credentials.

```sh
node --test test/cleanup.test.mjs test/sync.test.mjs
```

The [GitHub Actions workflow](.github/workflows/test.yml) runs the same command on pushes and pull requests using Node.js 24 on Linux. It has read-only repository access, no Google credentials and no deployment step. [Check the results](https://github.com/qayshp/gmail-cleanup-scripts/actions/workflows/test.yml) for the exact commit before publishing a release.

For a rule change, add a matching example and a near miss, run both suites and update the relevant guide in the same change. See [AGENTS.md](AGENTS.md) for shared review and deployment rules. The offline tests check the generated queries but cannot validate Gmail search results or live authorization.

## Google references

- [Gmail scopes and permanent deletion](https://developers.google.com/workspace/gmail/api/auth/scopes) · [Single-message deletion](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/delete) · [Gmail Spam retention](https://support.google.com/mail/answer/7015314)
- [Advanced services and method naming](https://developers.google.com/apps-script/guides/services/advanced) · [Script Properties](https://developers.google.com/apps-script/guides/properties) · [Installable triggers](https://developers.google.com/apps-script/guides/triggers/installable)
