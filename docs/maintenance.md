# Maintenance and recovery

## Find the running projects

Open [My Projects](https://script.google.com/home) in the intended Google account. Search by name, then verify the account, code, **Project Settings**, **Triggers** and **Executions**. Names alone do not establish identity.

| Project name | Source | Single hourly trigger | Script Properties used for state |
| --- | --- | --- | --- |
| Gmail Delayed Archive | [archive/Code.gs](../archive/Code.gs) | `archiveExpired` | `lastSuccess`, `githubSuccess` |
| Gmail Spam Cleanup - Seven Days | [spam/Code.gs](../spam/Code.gs) | `cleanSpam` | `spam7.` followed by a Gmail message ID |

The original private installations held the owner address, GitHub login and photo-scam display name in code. This public version gets **OWNER_EMAIL** and **GITHUB_USERNAME** from Script Properties and derives the photo display name from the mailbox name. Test identities are synthetic.

If you installed the [optional release updater](deployment.md), find the separate private project with an hourly `syncRelease` trigger. Check its `INSTALLED` property for the last verified release and inspect **Executions** for later failures. Run `previewSync` to check the live files against GitHub without writing anything.

## Archive logic

1. `preview` and `archiveExpired` run `checkRules_` before calling `runArchive_`. A script lock prevents overlap. `ownerEmail_` and `githubUsername_` validate configuration. A different mailbox or missing recovery label halts the run.
2. `runArchive_` collects every page of message IDs into a set before making changes. Search windows cover messages reaching each age threshold since the last successful scan, with three hours of overlap. The first checkpoint defaults to a week ago. The initial GitHub query covers the whole current inbox. Subsequent GitHub searches start three hours before the previous successful run. This incremental scan will leave much older codes alone.
3. The script rechecks membership in the inbox. Stars, the two recovery labels, drafts, sent mail, Spam and Trash protect a message. `github_` checks the sender and `X-GitHub-Sender`. It accepts your exact login or a conventional bot handle such as `example-app[bot]`. Another or missing actor is protected, even when the issue title resembles a verification code. `X-GitHub-Reason: author` explains why you received a message. It does not identify the commenter.
4. `kind_` uses sender, subject and snippets to recognize codes, selected short-lived login links, Google Voice forwards and routine sign-ins. It distinguishes known passkey and unusual-activity warnings from ordinary sign-ins. These are heuristics. New wording or languages may require additional rules.
5. `due_` compares elapsed milliseconds with Gmail's [internalDate](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages). A single [messages.modify](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/modify) adds the appropriate cleanup label and removes only `INBOX`. The script checks the returned labels. It preserves read state.
6. `gmailCall_` retries transient quota and service errors with backoff. Only a successful live pass advances the checkpoints. If the run stops partway, already archived messages naturally leave the inbox search.

When changing a classification, check whether the search in `runArchive_` will find that sender or subject. Update `kind_` and add both a positive example and a near miss to `checkRules_`. The offline Gmail fake deliberately returns extra matches. Test search syntax separately using a read-only Gmail search.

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
- `gmail_` has one mailbox write. In Apps Script, Gmail [messages.delete](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/delete) is named [Messages.remove](https://developers.google.com/apps-script/guides/services/advanced). It uses one ID, leaves the Spam label alone and bypasses Trash. It never calls “Not spam.” The API has no atomic condition requiring that the message still be in Spam. A move between the last read and the deletion could race with the script. Rescue uncertain mail early.

## Upgrade an existing installation

For a managed installation, follow [Publish an update](deployment.md#publish-an-update). The manual procedure below also works for first-time migration. Before an emergency manual edit, stop the updater's trigger and [reconcile the changes](deployment.md#stop-or-recover) before resuming.

1. Record the current Git commit and privately retain both installed files. Review any differences from Git and the current properties. Check **Executions** for running jobs. Before editing a live project, pause its timer by removing only that trigger. A **Head** trigger runs saved edits, including partially completed changes.
2. When migrating from the private originals, set `OWNER_EMAIL` in both projects and `GITHUB_USERNAME` in the archive project. Keep the existing archive checkpoints and pending spam timers. If there are too many properties for the editor, a temporary private setup function can merge just the new keys with [setProperties(values, false)](https://developers.google.com/apps-script/reference/properties/properties). Remove the temporary function afterward.
3. Apply the source and manifest from the same reviewed commit. Confirm the scope and Gmail v1 service. A changed spam rule will not revisit cached `skip` entries in live mode. Preview still evaluates them. For an intentional rescan clear only the relevant skip entries. Removing a live timer record starts a new seven-day wait.
4. Run the local tests and the project's `preview`. Review counts and inspect the relevant mail in Gmail before enabling a new rule. Never shorten the production timer to test a deletion.
5. Recreate one hourly trigger for the correct function, then check **Executions**. Save the installed commit privately, for example in a `SOURCE_COMMIT` Script Property. Keep a note of any local deviations.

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
