# Agents find the Usage docs through a skill rk writes, never through a Repo's CLAUDE.md

An agent in a Repo that installs a Public package reads its Usage docs from `node_modules`, so they match the installed version. It finds them through the `camocado-toolbox` skill, which repokit holds as a template and `rk` writes to the Repo's `.agents/skills/`: `rk init` writes it, and `rk skill check`, which `rk doctor` runs, reports it missing or unlike the template, and writes it with `--fix`. The skill names no version and holds no docs, only where they are, so it goes stale only when repokit changes it. `rk` never writes to a Repo's `CLAUDE.md` or `AGENTS.md`: those are the operator's instructions to their agents, and a tool writing into them injects its own.

## Considered options

- **A block between markers in the Repo's `AGENTS.md`**, as vite-plus writes from its `AGENTS.template.md`, even if `rk init` asked first. An agent always has it in context, where it sees a skill only when the skill's description matches its task, but it writes into a file a person keeps by hand.
- **A README line asking the reader to add a pointer to their `CLAUDE.md`**: no machinery, but a manual step in each Repo that nothing checks. The READMEs of CliKit and the oxlint package keep such a line, for a Repo without `rk`.
- **An `rk` command that prints the docs or their path**: versioned with the package, but an agent never runs a command it hasn't been told of, so it still needs a skill or an instruction, and it reaches only Repos with repokit installed.

## Consequences

- The skill is written only to `.agents/skills/`. When `.claude/skills` doesn't lead there, `rk skill check` reports it and fixes nothing: `rk` creates no links in a Repo.
- The path the skill names, `node_modules/@camocado/<package>/ai-docs/+router.md`, is a contract every version keeps (it was `ROUTER.md`, then `index.md`, until routers were named `+router.md`, before any version shipped), and the release check reads it from installed tarballs.
