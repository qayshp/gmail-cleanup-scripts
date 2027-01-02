# Privacy notice for Mail Script Sync and Gmail cleanup scripts

These are self-hosted Apps Script projects. Each installation runs in the Google account that authorizes it. The public repository distributes source code. It has no sign-in portal or centralized user database.

## Mail Script Sync

The optional updater uses Google's permission to view and manage Apps Script projects. That permission extends to all projects accessible to the account. The supplied code reads and replaces source and manifests only in the two configured projects. It checks the source against the last installed release to avoid overwriting local changes. These projects have Gmail access, so review each release before publishing it.

The updater checks the release link on `github.com`, reads release metadata from `api.github.com` and downloads public source from `raw.githubusercontent.com`. It reads and writes projects using the Google Apps Script API. The updater sends Google authorization only to the Google API. It does not send private script contents, target IDs, email addresses, or mailbox data to GitHub. GitHub receives normal request metadata such as network addresses, public repository paths and potentially the updater's identifier in Google's user agent.

The updater keeps project IDs, repository settings, release identifiers, file hashes, a throttle count and a retry deadline in private Script Properties. Rate-limit diagnostics include a request category, status and retry time. It records deployment summaries and errors in Google execution logs. Google manages authorization. The updater does not save access tokens. It does not request a Gmail permission.

## Mail projects

The archive script checks mailbox identity, message labels, headers, timestamps and snippets. It removes the Inbox label from qualifying messages and adds a recovery label. Creating the Routine notices label enables additional checks for selected utility, delivery, account, school and scheduling notices. Script Properties hold account settings, the configured GitHub login, scan timestamps and the last Pacific date checked. The script does not store subjects, class dates or snippets there.

The optional spam script checks mailbox identity, message and thread metadata, labels, headers and message structure. It can read full messages to check for attachments. It stores account settings, an optional deletion mode and message IDs with exclusions or timer records, including thread and change identifiers. Eligible messages are permanently deleted after seven unchanged days by default. Opting into `FIRST_SCAN` removes that wait, including for pending matches. Both modes perform final checks and bypass Trash.

Both scripts process mail within Google. Neither sends message data to the repository maintainer, GitHub, advertisers or an AI provider. Logs report checks and counts. The spam script also logs the rule name for each completed deletion. Google may retain execution records and diagnostics. Keep project access private. Anyone with editing access could change the code run by a trigger.

## Retention and control

Script Properties persist until the scripts replace or remove them, or you remove them. The spam script drops records that leave its scan. Removing a timer record resets the wait only in seven-day mode. To disconnect, remove the relevant time triggers, revoke access in [Google Account connections](https://myaccount.google.com/connections), and remove stored properties or the private projects if you no longer need them. Revocation does not undo mailbox changes.

The scripts use Google API data only to provide the functions described here, in accordance with the [Google API Services User Data Policy](https://developers.google.com/terms/api-services-user-data-policy), including Limited Use requirements. For questions about an installation, contact the owner shown on its Google consent screen. Never post account details, private source, message identifiers, credentials or logs in a public issue.

## GitHub Actions

The optional [Actions deployment](docs/actions.md) stores two project IDs, an OAuth client ID, client secret and refresh token in GitHub production environment secrets. Approved jobs can edit **all** accessible Apps Script projects and inspect execution metadata. This can indirectly affect Gmail through existing script permissions. Review every workflow revision and environment approval. The runner reads script contents and process metadata in memory. It does not request Gmail scopes, publish script IDs or save Google responses as artifacts. Public logs and statuses disclose versions, changed package names and verification outcomes. The pre-approval summary uses reviewed notes from the repository, links to public test and release records and a diff of public release files. Discovery has no Google secrets and never reads live project files. Disable polling, cancel pending jobs, revoke the dedicated Google grant and remove the environment secrets to disconnect. This does not stop the mail triggers.

The optional Cloud setup runs a short-lived server behind an authenticated private preview. Its hosting provider handles the Google callback URL, which contains a temporary authorization code. The helper suppresses request logs, uses PKCE, checks state and a secure browser cookie, and exchanges the code in memory. Use a trusted environment and remove temporary setup credentials afterwards.
