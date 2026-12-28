# Working on the Gmail scripts

Start with [README.md](README.md) and [the maintenance guide](docs/maintenance.md). The project names, timers, setup steps, state and recovery procedures are there so no previous chat is needed.

- This repository is public. Use synthetic examples. Keep owner values, project IDs, execution logs, mailbox exports, message IDs, local credentials and personal data out of commits, issues and PRs.
- Keep `gmail.modify` in the archive manifest and full Gmail access isolated in the spam manifest. Neither mail project needs external web requests. The optional third project in `sync/` uses project editing and external requests. Keep Gmail access out of it and keep its own upgrades manual.
- Treat publishing a stable release as a production deployment. Confirm deployment authority separately from permission to push. Follow [the release guide](docs/deployment.md) and preserve the repository, author, version, source, manifest and drift checks.
- A commit does not deploy a script. Before editing a live installation, check the requested scope, account, current code, manifest, settings and triggers. Preserve unrelated customizations. Never paste a private project's contents into a public diff without sanitizing it.
- Preserve message-level filtering. Keep uncertain GitHub senders visible. The recipient, issue owner and subscription reason cannot establish authorship.
- Preserve the Spam, version, delay, protected-label, attachment and single-message checks. Never empty Spam, clear the Spam label or move an eligible message to Trash as an intermediate step. Exercise destructive paths with fake services.
- Explain any proposed permission expansion, shorter wait or broader deletion rule before enabling it.

## Verification

1. Add positive and near-miss tests. Check the Gmail search query as well as the local classifier.
2. Run `node --test test/cleanup.test.mjs test/sync.test.mjs` from the root. No network access or Gmail credentials are needed.
3. For an authorized live update, follow [Upgrade an existing installation](docs/maintenance.md#upgrade-an-existing-installation). Verify the preview, trigger count, selected function and execution log. Report the Git commit separately from what was installed and checked in Google.
