# Working on the Gmail scripts

Start with the [project overview](README.md) and [status and next steps](docs/status.md). Check the working tree, remote branches, open work and release before relying on a checkpoint. Preserve concurrent changes. Use only the guide needed for the task.

## Boundaries for contributors and agents

- This repository is public. Use synthetic examples. Keep account settings, project IDs, execution logs, mailbox exports, message IDs, credentials and personal data out of files, issues and PRs. Check the public author identity in Git metadata separately.
- Keep `gmail.modify` in the archive manifest and full Gmail access isolated in the spam manifest. Neither mail project needs external web requests. The optional third project in `sync/` uses project editing and external requests. Keep Gmail access out of it and keep its own upgrades manual.
- Treat publishing a stable release as a production deployment. Get the installation owner's authorization before release, live changes or permission changes. Follow [the release guide](docs/deployment.md) and preserve the repository, author, version, source, manifest and drift checks.
- Before editing an installation, confirm the account, source, manifests, settings, triggers and active executions. Preserve archive checkpoints, spam timers, updater state and local customizations. Use private access only when authorized. Even a preview can read real messages.
- Preserve message-level filtering. Keep uncertain GitHub senders visible. The recipient, issue owner and subscription reason cannot establish authorship.
- Preserve the Spam, version, protected-label, attachment and single-message checks in both modes. Keep seven days as the default. Only an explicit `SPAM_MODE=FIRST_SCAN` skips the wait. Never empty Spam, clear the Spam label or move an eligible message to Trash as an intermediate step. Exercise destructive paths with fake services.
- Check the optional Routine notices label and Spam mode separately from installed code. Record the effective policy privately. Neither setting travels with a Git release.
- Explain any proposed permission expansion, shorter wait or broader deletion rule before enabling it.

## Before handing off

1. For behavior changes, add positive and near-miss tests. Check the Gmail query as well as the classifier. Run [all offline suites](README.md#test-and-maintain) from the root, then check the diff, links and referenced commands. Exercise release failures with simulated services.
2. Update affected documentation in the same change. Put installation and user behavior in [README](README.md), rule rationale and recovery in [maintenance](docs/maintenance.md), updater decisions in [deployment](docs/deployment.md) and data handling in [privacy](PRIVACY.md).
3. When evidence or direction changes, update [status](docs/status.md) with the date, tested revision, environment, method, result and limits. Preserve the reason for superseded approaches. Link active issues or PRs and leave the next check with a success condition. Label proposals separately from agreed work.
4. Report local tests, pushed revision, released tag and observed Google state separately. Distinguish commands actually run from instructions reviewed. For an authorized [live update](docs/maintenance.md#upgrade-an-existing-installation), verify previews, trigger counts, handlers and execution summaries.

For a milestone review, use the [documentation review checklist](https://gist.github.com/qayshp/0238dd40b2e951c3fa985c6e8af80c61) and ask a fresh reader to reproduce the baseline from the repository alone. Check other branches, worktrees, stashes, untracked and ignored files, side experiments and hosted artifacts. Preserve unique safe examples as regression tests. Keep restricted evidence in approved private storage and review public diffs, history, metadata and CI output for disclosures. Routine changes need only the affected sections.

For [protected Actions deployments](docs/actions.md), review the workflow and runner on main separately from release data. Keep production secrets out of CI. Preserve the ordered pins, reviewer gate and single-writer handoff. Keep the legacy updater installed through independent production verification. A passing process status alone cannot establish mailbox outcomes.
