# Maintenance and recovery

## Find the running projects

Open [My Projects](https://script.google.com/home) in the intended Google account. Search by name, then verify the account, code, **Project Settings**, **Triggers** and **Executions**. Names alone do not establish identity.

| Project name | Source | Single hourly trigger | Script Properties used for state |
| --- | --- | --- | --- |
| Gmail Delayed Archive | [archive/Code.gs](../archive/Code.gs) | `archiveExpired` | `lastSuccess`, `githubSuccess`, optional `noticeSuccess`, `noticeDay` and `linkNoticeScan` |
| Gmail Spam Cleanup | [spam/Code.gs](../spam/Code.gs) | `cleanSpam` | Optional `SPAM_MODE` and `spam7.` followed by a Gmail message ID |

Older installations may still be named **Gmail Spam Cleanup - Seven Days**. Always check the [effective mode](#choose-or-change-the-wait) in the execution summary. The name and the `spam7.` storage prefix stay the same when timing changes.

The original private installations held the owner address, GitHub login and photo-scam display name in code. This public version gets **OWNER_EMAIL** and **GITHUB_USERNAME** from Script Properties and derives the photo display name and personalized Paramount greeting from the mailbox name. Test identities are synthetic.

For the [optional updater](deployment.md), find the private project with an hourly `syncRelease` trigger. Check its `INSTALLED` property for the last verified mail release and inspect **Executions** for later failures. Run `previewSync` to check the live mail files against GitHub without writing anything. Check the [updater revision separately](deployment.md#maintain-the-updater).

## Read an execution

Open **Executions** as the [trigger creator](https://developers.google.com/apps-script/guides/triggers/installable). Expand a specific run. Check **Time-Driven** for scheduled runs and **Editor** for manual ones. Look for the expected handler, completed status and a fresh summary from that run. The mail scripts log `live: false` in preview and `live: true` when applying changes.

| Summary | Interpretation |
| --- | --- |
| Archive | `checked` counts unique IDs before local filters. `codes`, `logins`, `github` and `notices` count messages that would be archived in preview or were archived in a completed live run. When present, `dailyNoticeScan` gives the Pacific date of the daily search including class requests. Only a live run advances `noticeDay`. |
| Spam | `mode` reports the timing in use. `listed` counts unique search hits. `matched` counts eligible template matches before the final checks. `due` counts those passing **all** final checks. Preview always reports zero `deleted`. If present, `probed` describes one preview sample. |
| Updater | `Verified` means the updater recorded the release. `Already installed` can skip reading both projects. Check the final outcome after a rate-limit warning. A cooldown or deferral leaves the release unverified. See [deployment behavior](deployment.md#what-gets-replaced). |

A busy script lock can end a run normally without a summary. Archive self-checks may still print. If the summary is missing, check the overlapping execution and next run before concluding there were zero matches. A failed live run may already have made changes.

## Archive logic

`preview` and `archiveExpired` run `checkRules_` before calling `runArchive_`. A lock prevents overlap. A wrong mailbox, invalid GitHub login or missing [required label](../README.md#install-from-scratch) halts the run. The optional notices label controls only the extra rules below.

**GitHub.** For `notifications@github.com`, `github_` accepts only your exact login or a conventional bot such as `example-app[bot]` in `X-GitHub-Sender`. Another or missing actor stays visible even in the same thread. `X-GitHub-Reason: author` explains delivery and cannot identify the commenter. The first search covers the inbox. Later searches cover new messages with three hours of overlap. Eligible messages archive on discovery, except subjects beginning with `[owner/repo] Run failed:` or `[owner/repo] PR run failed:`. A separate search revisits failures at 24 hours so they remain visible while actionable.

All archive rules skip messages with a missing sender or subject, or conflicting From, Subject or GitHub actor headers. Identical duplicates are safe to collapse. Taking the first header alone could hide a human reply.

**Codes and sign-ins.** `kind_` checks subject and snippet for recognized incident warnings first. “We blocked a suspicious sign-in” overrides a code subject. “If you didn't request this code, ignore it” still allows archiving. Codes, supported Google Voice forwards and short-lived links wait 24 hours, including Sony's exact “Request to Sign In with Passkey”. Recognized passkey changes stay visible. Colgate data downloads require the exact sender and subject and a snippet confirming the link expires after ten minutes. They use the 24-hour code window. Routine sign-ins, including Todoist's specific new-device notice, wait 72 hours. New wording and warnings beyond the snippet can escape detection.

### Optional routine notices

Create the nested Gmail label `Cleanup/Automated/Routine notices` to opt in. An active timer can use it from its next scan. To inspect results first, pause the archive trigger, create the label, run `preview` and check `notices` before resuming. Without the label, these sender addresses are skipped. Each entry in `NOTICES` requires its exact address and a matching subject. Recognized warnings such as a declined payment or action required in the subject or snippet block archiving.

| Earliest archive | Recognized templates |
| --- | --- |
| 48 hours | Seattle City Light peak kW or kWh alerts and USPS daily digests or mail delivery confirmations |
| 72 hours | Selected purchase, expense or deposit confirmations from American Express, Capital One, BECU, GreenFi and Synchrony |
| 168 hours | Seattle Schools Source progress and detailed attendance reports, Facebook close-friend post activity and the specific subscription reminder with two days left and an invitation to enable renewal |
| Day after receipt | Google Calendar daily agenda and King County Metro single-trip cancellations or restorations for today |
| Day after class | CorePower substitute requests with a valid class date and matching weekday in the subject |

On the first successful live run with Routine notices enabled, `linkNoticeScan` records completion of an extra inbox search for older Colgate data downloads and the two new notice senders. All age, warning and label checks still apply. Preview leaves this marker unchanged. Later runs use normal windows. Colgate remains a code rule even without the optional label.

Date rules use `America/Los_Angeles` even across daylight saving changes. Once per Pacific date the script searches those senders without a lower age bound. A request can arrive weeks before its class. Once `noticeDay` records today's successful scan, another preview skips that daily search.

Compare the raw Subject header to the rule when troubleshooting a missed class request. The inbox list can hide repeated spaces around a day or time. The class rule collapses whitespace before matching and still checks the weekday and calendar date. An upgrade does not clear the daily checkpoint.

### Search windows and recovery

Hour thresholds use Gmail's [internalDate](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages). Searches cover messages crossing each threshold since the last success with three hours of overlap. The first `lastSuccess` and `noticeSuccess` windows start from a checkpoint one week ago. Older mail can be missed. Re-enabling notices resumes from the retained checkpoint.

All searches finish before writes. The script deduplicates IDs and rechecks inbox membership. Stars, any recognized recovery label, drafts, sent mail, Spam and Trash protect a message. A single [messages.modify](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/modify) adds the recovery label and removes only `INBOX`, preserving read state. Move a message back to the inbox with its label attached to keep it visible. `gmailCall_` retries transient errors with backoff. Only successful live runs advance checkpoints. Previously archived messages leave the inbox search even if a later write fails.

When changing a classification, check the query in `runArchive_` as well as `kind_`. Add a match and a near miss to `checkRules_`. For example, “Your Timeline” has no sign-in keyword. Both age searches include `noreply-maps-timeline@google.com` so the classifier can check the new-smartphone wording. A monthly summary from that address stays in the inbox.

The [offline tests](../test/cleanup.test.mjs) inspect the search terms, initial and resumed windows, page tokens and repeated IDs. They simulate an interrupted listing in each project. A failed page must leave the archive checkpoints and Spam timers intact, with no mail changes. The fake supplies results directly. Confirm actual retrieval with an authorized read-only [Gmail API search](https://developers.google.com/workspace/gmail/api/guides/filtering). The Gmail web interface can match across threads.

## Spam logic

A message must already be in Spam. Gmail's own retention applies independently to every message that stays there.

### The six campaigns

`decode_` handles encoded UTF-8 words and Unicode normalization. `header_` expects a unique From and Subject. `campaign_` checks both a normalized display name and specific wording. It skips reply and forward prefixes and a list of known provider domains. This precaution cannot authenticate senders.

| Rule | Display name | Subject clue |
| --- | --- | --- |
| photos | `ownerName_` takes the part of OWNER_EMAIL before @, normalizes it and keeps lowercase ASCII letters and digits | Blocked, locked or suspended account followed by a threat to delete or remove photos and videos |
| payment | Payment Declined | Suspension today, locked cloud account or a final notice of file deletion today |
| paramount | Paramount | The “Expiired” template or the exact personalized “Hi” greeting with the mailbox name, “Youur Accouunt” and the removal threat |
| norton | Norton Security Alert | Suspended Norton account, optionally followed by a numeric date |
| sams | Sam's Club | Plus membership expiration and the $9.99 renewal pitch |
| endurance | Endurance Auto | Urgent year-specific pricing pitch with $300 off and an ending-soon claim |

Brand mentions, generic payment failures and medical offers alone do not qualify. Inspect the exact expressions in `campaign_` before applying them to a different mailbox.

### Choose or change the wait

| Spam project's `SPAM_MODE` | Effect on the next live scan |
| --- | --- |
| Missing, empty or `SEVEN_DAYS` | Waits 168 hours from first live observation of an unchanged eligible message. The message must also be at least that old. A version change, even marking mail read, can restart the wait. |
| `FIRST_SCAN` | Can permanently delete new and previously timed matches immediately. There is **no review window or recovery**. The same six campaigns and final checks apply. |
| Any other value | Stops the scan before listing messages. |

1. Obtain the owner's approval for the timing. Review Spam and rescue legitimate mail first. For a preview before activation, remove the `cleanSpam` trigger and wait for active runs to finish.
2. Under **Project Settings → Script Properties**, set only `SPAM_MODE` to `FIRST_SCAN` to opt in or `SEVEN_DAYS` to revert. Preserve all other properties. A code update leaves this setting in place.
3. Save, verify the setting and run **preview**. Confirm `live: false`, the expected `mode`, `due` and zero deletions. Preview can read full messages but never changes mail or timer state. If `mode` is absent, check the installed revision.
4. Resume with one hourly `cleanSpam` trigger and verify its [live summary](#read-an-execution). Do not run the live function as a test. Pausing preserves timestamps, so a retained seven-day timer can already be due when a run resumes.

### Checks in both modes

- `scan_` obtains a lock, runs `selfTest_`, verifies the owner and pages through Spam, excluding starred mail and Gmail-detected attachments. Each property stores either `skip:2` for a nonmatching immutable sender and subject, or the message and thread IDs, rule, first observation time and message version. These values are private and should stay out of Git.
- `candidate_` requires `SPAM`. It allows only `UNREAD` and the standard category labels alongside it. Important, any personal label or any other additional label prevents deletion. Leaving the eligible list clears the record on the next live pass.
- `finish_` requires a one-message thread and fetches the message again. `same_` rechecks message and thread IDs, Gmail [historyId](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages), Spam status, labels and rule against the timer or this scan's metadata. A missing, invalid or future receipt time blocks deletion. `attached_` checks the MIME tree recursively.
- A failed final check clears any saved timer on a live pass. A later match must qualify again under the active mode. An API exception interrupts the scan instead.
- `gmail_` has one mailbox write. In Apps Script, Gmail [messages.delete](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/delete) is named [Messages.remove](https://developers.google.com/apps-script/guides/services/advanced). It uses one ID, leaves the Spam label alone and bypasses Trash. It never calls “Not spam.” The API has no atomic condition requiring that the message still be in Spam. A move between the last read and the deletion could race with the script. Rescue uncertain mail early.

## Upgrade an existing installation

For a managed installation, follow [Publish an update](deployment.md#publish-an-update). The manual procedure below also works for first-time migration. Before an emergency manual edit, stop the updater's trigger and [reconcile the changes](deployment.md#stop-or-recover) before resuming.

1. Record the current Git commit and privately retain both installed files. Review any differences from Git and the current properties. Check **Executions** for running jobs. Before editing a live project, pause its timer by removing only that trigger. A **Head** trigger runs saved edits, including partially completed changes.
2. When migrating from the private originals, set `OWNER_EMAIL` in both projects and `GITHUB_USERNAME` in the archive project. Keep the existing archive checkpoints and pending spam timers. If there are too many properties for the editor, a temporary private setup function can merge just the new keys with [setProperties(values, false)](https://developers.google.com/apps-script/reference/properties/properties). Remove the temporary function afterward.
3. Apply the source and manifest from the same reviewed commit. Confirm the scope and Gmail v1 service. The personalized Paramount update rechecks legacy `skip` entries and saves remaining misses as `skip:2`. Preview ignores the cache. Preserve existing timers. Future campaign changes must review the cache version before rollout. A missing or zero Gmail internal date blocks deletion even in first-scan mode. Removing a timer resets the wait only in seven-day mode.
4. Run the local tests and the project's `preview`. Review counts and inspect the relevant mail in Gmail before enabling a new rule. Never shorten the production timer to test a deletion.
5. Recreate one hourly trigger for the correct function, then [verify its summary](#read-an-execution). For a manual installation record the installed commit privately, for example in a `SOURCE_COMMIT` Script Property. This optional note is maintained by hand. For a managed installation use the updater's `INSTALLED` record.

## Diagnose or stop a run

| Symptom | What to check |
| --- | --- |
| No scheduled runs | Check the signed-in account in [My Triggers](https://script.google.com/home/triggers), handler name, authorization and last execution. |
| Wrong mailbox or missing label | Check the primary Gmail address, login and two required label paths. Check the optional third path if notices are missing. Keep the account guard enabled. |
| Gmail is undefined or permission denied | Restore the correct manifest, check Gmail v1 under Services and run preview again to authorize. |
| Quota or runtime error | Check [Gmail quotas](https://developers.google.com/workspace/gmail/api/guides/quotas) and retry on the next hourly scan. Some work may already have completed. |
| An old spam message remains | Check the mode, version changes, other labels, thread size and attachments. In seven-day mode, check the date first observed. |
| Unexpected classification | Stop the affected trigger. Restore archived mail with its label attached. Rescue legitimate mail from Spam while it exists. Permanent deletion cannot be undone. |

To roll back, restore the previous known-good pair of files, verify matching configuration, then preview before restoring the timer. To uninstall, remove that trigger and revoke the project's access in [Google Account connections](https://myaccount.google.com/connections). Deleting a GitHub repository does not stop a timer.
