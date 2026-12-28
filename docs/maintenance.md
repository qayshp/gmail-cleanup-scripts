# Maintenance and recovery

## Find the running projects

Open [My Projects](https://script.google.com/home) in the intended Google account. Search by name, then verify the account, code, **Project Settings**, **Triggers** and **Executions**. Names alone do not establish identity.

| Project name | Source | Single hourly trigger | Script Properties used for state |
| --- | --- | --- | --- |
| Gmail Delayed Archive | [archive/Code.gs](../archive/Code.gs) | `archiveExpired` | `lastSuccess`, `githubSuccess` |
| Gmail Spam Cleanup - Seven Days | [spam/Code.gs](../spam/Code.gs) | `cleanSpam` | `spam7.` followed by a Gmail message ID |

The original private installations held the owner address, GitHub login and photo-scam display name in code. This public version gets **OWNER_EMAIL** and **GITHUB_USERNAME** from Script Properties and derives the photo display name from the mailbox name. Test identities are synthetic.

For the [optional updater](deployment.md), find the private project with an hourly `syncRelease` trigger. Check its `INSTALLED` property for the last verified mail release and inspect **Executions** for later failures. Run `previewSync` to check the live mail files against GitHub without writing anything. Check the [updater revision separately](deployment.md#maintain-the-updater).

## Read an execution

Open **Executions** as the [trigger creator](https://developers.google.com/apps-script/guides/triggers/installable). Expand a specific run. Check **Time-Driven** for scheduled runs and **Editor** for manual ones. Look for the expected handler, completed status and a fresh summary from that run. The mail scripts log `live: false` in preview and `live: true` when applying changes.

| Summary | Interpretation |
| --- | --- |
| Archive | `checked` counts unique IDs before local filters. `codes`, `logins` and `github` count messages that would be archived in preview or were archived in a completed live run. |
| Spam | `listed` counts unique search hits. `matched` counts eligible template matches before the final checks. `due` counts those passing **all** final checks. Preview always reports zero `deleted`. If present, `probed` describes one preview sample. |
| Updater | `Verified` means the updater recorded the release. `Already installed` can skip reading both projects. A rate-limit warning means the check was deferred. See [deployment behavior](deployment.md#what-gets-replaced). |

A busy script lock can end a run normally without a summary. Archive self-checks may still print. If the summary is missing, check the overlapping execution and next run before concluding there were zero matches. A failed live run may already have made changes.

## Archive logic

1. `preview` and `archiveExpired` run `checkRules_` before calling `runArchive_`. A script lock prevents overlap. `ownerEmail_` and `githubUsername_` validate configuration. A different mailbox or missing recovery label halts the run.
2. `runArchive_` collects every page of message IDs into a set before making changes. Search windows cover messages reaching each age threshold since the last successful scan, with three hours of overlap. The first checkpoint defaults to a week ago. The initial GitHub query covers the whole current inbox. Subsequent GitHub searches start three hours before the previous successful run. This incremental scan will leave much older codes alone.
3. The script rechecks membership in the inbox. Stars, the two recovery labels, drafts, sent mail, Spam and Trash protect a message. `github_` checks the sender and `X-GitHub-Sender`. It accepts your exact login or a conventional bot handle such as `example-app[bot]`. Another or missing actor is protected, even when the issue title resembles a verification code. `X-GitHub-Reason: author` explains why you received a message. It does not identify the commenter.
4. For other mail, `kind_` checks the subject and Gmail snippet for recognized incident warnings before checking codes, short-lived login links, Google Voice forwards and routine sign-ins. A subject like “Your verification code” used to win over “We blocked a suspicious sign-in” in the snippet. That combination now stays visible. Ordinary advice like “If you didn't request this code, ignore it” still allows archiving. New wording, other languages and warnings beyond the snippet can escape detection.
5. `due_` compares elapsed milliseconds with Gmail's [internalDate](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages). A single [messages.modify](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/modify) adds the appropriate cleanup label and removes only `INBOX`. The script checks the returned labels. It preserves read state.
6. `gmailCall_` retries transient quota and service errors with backoff. Only a successful live pass advances the checkpoints. If the run stops partway, already archived messages naturally leave the inbox search.

Immediate sender filters would hide a fresh code or new-device notice when it matters most. A thread-level archive could hide a human reply alongside a bot update. Keep the delay and per-message actor checks independent.

When changing a classification, check the query in `runArchive_` as well as `kind_`. Add a match and a near miss to `checkRules_`. For example, “Your Timeline” has no sign-in keyword. Both age searches include `noreply-maps-timeline@google.com` so the classifier can check the new-smartphone wording. A monthly summary from that address stays in the inbox.

The [offline tests](../test/cleanup.test.mjs) inspect the search terms, initial and resumed windows, page tokens and repeated IDs. They simulate an interrupted listing in each project. A failed page must leave the archive checkpoints and Spam timers intact, with no mail changes. The fake supplies results directly. Confirm actual retrieval with an authorized read-only [Gmail API search](https://developers.google.com/workspace/gmail/api/guides/filtering). The Gmail web interface can match across threads.

## Spam logic

A message must already be in Spam to start a timer. Gmail's own retention applies independently to every message that stays there.

### The six campaigns

`decode_` handles encoded UTF-8 words and Unicode normalization. `header_` expects a unique From and Subject. `campaign_` checks both a normalized display name and specific wording. It skips reply and forward prefixes and a list of known provider domains. That list is a precaution, not proof of sender identity.

| Rule | Display name | Subject clue |
| --- | --- | --- |
| photos | `photoName_` takes the part of OWNER_EMAIL before @, normalizes it and keeps lowercase ASCII letters and digits | Blocked, locked or suspended account followed by a threat to delete or remove photos and videos |
| payment | Payment Declined | Suspension today, locked cloud account or a final notice of file deletion today |
| paramount | Paramount | The particular “Expiired”, “Youur”, “Accouunt” removal template |
| norton | Norton Security Alert | Suspended Norton account, optionally followed by a numeric date |
| sams | Sam's Club | Plus membership expiration and the $9.99 renewal pitch |
| endurance | Endurance Auto | Urgent year-specific pricing pitch with $300 off and an ending-soon claim |

Brand mentions, generic payment failures and medical offers alone do not qualify. Inspect the exact expressions in `campaign_` before applying them to a different mailbox.

### Seven-day clock

- `scan_` obtains a lock, runs `selfTest_`, verifies the owner and pages through Spam, excluding starred mail and Gmail-detected attachments. Each property stores either `skip` for a nonmatching immutable sender and subject, or the message and thread IDs, rule, first observation time and message version. These values are private and should stay out of Git.
- `candidate_` requires `SPAM`. It allows only `UNREAD` and the standard category labels alongside it. Important, any personal label or any other additional label prevents deletion. Leaving the eligible list clears the record on the next live pass.
- `same_` checks IDs, rule and Gmail [historyId](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages). A change starts a fresh wait. Even marking a message read can delay removal. `due_` requires 168 elapsed hours since first observation, regardless of how old the email was when first found.
- `finish_` requires a one-message thread. It fetches the message again, rechecks its version, Spam status, protected labels, template and receipt age, and calls `attached_` recursively on the MIME tree. A preview can read a full message to test integration but never advances timers or deletes real mail.
- If a due message fails a final check, the live scan clears its timer. If it qualifies later, a new 168-hour wait begins. An API exception interrupts the scan instead. Pausing a trigger leaves existing timestamps intact, so a message can be due on the first run after a pause or upgrade.
- `gmail_` has one mailbox write. In Apps Script, Gmail [messages.delete](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/delete) is named [Messages.remove](https://developers.google.com/apps-script/guides/services/advanced). It uses one ID, leaves the Spam label alone and bypasses Trash. It never calls “Not spam.” The API has no atomic condition requiring that the message still be in Spam. A move between the last read and the deletion could race with the script. Rescue uncertain mail early.

## Upgrade an existing installation

For a managed installation, follow [Publish an update](deployment.md#publish-an-update). The manual procedure below also works for first-time migration. Before an emergency manual edit, stop the updater's trigger and [reconcile the changes](deployment.md#stop-or-recover) before resuming.

1. Record the current Git commit and privately retain both installed files. Review any differences from Git and the current properties. Check **Executions** for running jobs. Before editing a live project, pause its timer by removing only that trigger. A **Head** trigger runs saved edits, including partially completed changes.
2. When migrating from the private originals, set `OWNER_EMAIL` in both projects and `GITHUB_USERNAME` in the archive project. Keep the existing archive checkpoints and pending spam timers. If there are too many properties for the editor, a temporary private setup function can merge just the new keys with [setProperties(values, false)](https://developers.google.com/apps-script/reference/properties/properties). Remove the temporary function afterward.
3. Apply the source and manifest from the same reviewed commit. Confirm the scope and Gmail v1 service. A changed spam rule will not revisit cached `skip` entries in live mode. Preview still evaluates them. For an intentional rescan clear only the relevant skip entries. Removing a live timer record starts a new seven-day wait.
4. Run the local tests and the project's `preview`. Review counts and inspect the relevant mail in Gmail before enabling a new rule. Never shorten the production timer to test a deletion.
5. Recreate one hourly trigger for the correct function, then [verify its summary](#read-an-execution). For a manual installation record the installed commit privately, for example in a `SOURCE_COMMIT` Script Property. This optional note is maintained by hand. For a managed installation use the updater's `INSTALLED` record.

## Diagnose or stop a run

| Symptom | What to check |
| --- | --- |
| No scheduled runs | Check the signed-in account in [My Triggers](https://script.google.com/home/triggers), handler name, authorization and last execution. |
| Wrong mailbox or missing label | Check the primary Gmail address, login and both nested label paths. Keep the account guard enabled. |
| Gmail is undefined or permission denied | Restore the correct manifest, check Gmail v1 under Services and run preview again to authorize. |
| Quota or runtime error | Check [Gmail quotas](https://developers.google.com/workspace/gmail/api/guides/quotas) and retry on the next hourly scan. Some work may already have completed. |
| An old spam message remains | Check the date first observed, version changes, other labels, thread size and attachments. An old message can have a new timer. |
| Unexpected classification | Stop the affected trigger. Restore archived mail with its label attached. Rescue legitimate mail from Spam while it exists. Permanent deletion cannot be undone. |

To roll back, restore the previous known-good pair of files, verify matching configuration, then preview before restoring the timer. To uninstall, remove that trigger and revoke the project's access in [Google Account connections](https://myaccount.google.com/connections). Deleting a GitHub repository does not stop a timer.
