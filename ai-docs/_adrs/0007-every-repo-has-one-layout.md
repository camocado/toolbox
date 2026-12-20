# Every Repo has one layout, by convention

`rk` works with one layout: packages under `packages/`, apps under `apps/`, and AI docs in `ai-docs/` and `work/`. None of these is a setting. repokit is for the operator's own Repos, which share that layout, so a setting would add cases to every command and serve no Repo.

## Consequences

- A Repo laid out another way has to move its folders before `rk` can manage it.
- Packages elsewhere, such as `scratchpad/`, are never created, made public or removed by `rk`.
- `.rk/settings.json` holds only what differs between Repos, such as the scopes.
