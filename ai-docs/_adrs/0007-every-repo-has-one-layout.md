# Every Repo has one layout, by convention

`rk` works with one layout: packages under `packages/`, apps under `apps/`, and AI docs in `ai-docs/` and `work/`. None of these is a setting. repokit is for the operator's own Repos, which share that layout, so a setting would add cases to every command and serve no Repo.

## Consequences

- A Repo laid out another way has to move its folders before `rk` can manage it.
- Packages elsewhere, such as `scratchpad/`, are never created, made public or removed by `rk`.
- `.rk/settings.json` holds only what differs between Repos, such as the scopes.
- A Public package's Usage docs are in `ai-docs/<dir>/usage/`, `<dir>` being its folder under `packages/`; `ai-docs/<dir>/` itself stays about working on the package. Its build copies `usage/` to `packages/<dir>/ai-docs/`, which git ignores and the package ships. A Repo with no Public package has no `usage/` folder, so its `ai-docs/` is laid out as any other's.
- The skill that points agents at the Usage docs is in `.agents/skills/` ([ADR-0010](./0010-agents-find-usage-docs-through-a-skill.md)).
