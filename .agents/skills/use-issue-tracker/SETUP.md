# Setting up the issue tracker

Run when `SKILL.md` sends you here: a fork without `ai-docs/ISSUE-TRACKER.md`. As a worker, don't set up: stop and report that the repo needs it.

## 1. Present and confirm

Say the repo is a fork, with its upstream parent (`gh repo view --json parent`), and ask the operator which repo issues go to.

Done when the operator has named the target repo.

## 2. Write

**`ai-docs/ISSUE-TRACKER.md`**, with the confirmed target repo, and a line for it in `ai-docs/+router.md`:

```md
# Issue tracker

Which repo `use-issue-tracker` files issues in, since this one is a fork.

**Repo:** <owner/name>
```

Report the file, then go back to the step that sent you here.
