# repokit

`packages/repokit`, the `rk` CLI built on CliKit and its `repo` submodule, and where this Repo's conventions live: commands under `src/commands/`, the Repo model, which is the planners, settings and rules, under `src/repo/`, and the files its commands copy under `templates/`. Each command's `--help` says what it does; these files hold why, and what no one file shows.

<!-- router -->
- [SETTINGS.md](./SETTINGS.md): `.rk/settings.json`, `rk init` and `rk config`, and how rk finds the Repo. Open before changing a setting or a command that reads one.
- [PACKAGES.md](./PACKAGES.md): the rules `pkg check` holds packages to, the kinds of package and how each builds, and what `pkg add` makes. Open before changing a `pkg` or `dep` command or a rule.
- [PLANNERS.md](./PLANNERS.md): how a command that changes files plans, commits and runs tools, and how repokit's checks report. Open before adding or changing a planner, a check or `doctor`.
- [AI-DOCS.md](./AI-DOCS.md): `ai-doc check`, `area add`, `area rm` and `clean`. Open before changing an `ai-doc` command.
- [MARKDOWN.md](./MARKDOWN.md): `md check`, which files it reads and where their links may lead. Open before changing it.
- [TOOLBOX-SKILL.md](./TOOLBOX-SKILL.md): the skill that leads agents in other Repos to the Usage docs, and how `skills add` offers it alone. Open before changing it, adding a Public package, or writing a skill in `.agents/skills/` by hand.
- [Usage docs](../../packages/repokit/ai-docs/+router.md): repokit's, in the package, which ship with it, for agents running `rk` in another Repo. Open before changing a command's behaviour, and keep them in step.
- [camocado-repokit](../../packages/repokit/skills/camocado-repokit/SKILL.md): repokit's Package skill, which ships with it, for agents running `rk` in another Repo. Open before changing a command's behaviour or a Finding, and keep it in step.
<!-- /router -->
