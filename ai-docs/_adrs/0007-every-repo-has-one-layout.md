# Every Repo has one layout, by convention

`rk` works with one layout: packages under `packages/`, apps under `apps/`, and AI docs in `ai-docs/` and `work/`. None of these is a setting. repokit is for the operator's own Repos, which share that layout, so a setting would add cases to every command and serve no Repo.

## Consequences

- A Repo laid out another way has to move its folders before `rk` can manage it.
- Packages elsewhere, such as `scratchpad/`, are never created, made public or removed by `rk`.
- `.rk/settings.json` holds only what differs between Repos, such as the scopes.
- A Public package's Usage docs are in its own folder, in `ai-docs/` beside its `package.json`, and ship as they are written: `files` lists them. The root `ai-docs/` is about working on the Repo and never ships; a package's folder there links to its Usage docs. Writing them in the root `ai-docs/` and copying them in at build was the alternative: one tree for all docs, but a copy step in every build, a link that resolves here and not once shipped, and no link to the package's README. A Repo with no Public package has no Usage docs, so its `ai-docs/` is laid out as any other's.
- The skill that points agents at the Usage docs is in `.agents/skills/` ([ADR-0010](./0010-agents-find-usage-docs-through-a-skill.md)).
