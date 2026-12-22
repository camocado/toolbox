# Agents find the Usage docs through a skill a person installs, never through a Repo's CLAUDE.md

An agent in a Repo that installs a Public package reads its Usage docs from `node_modules`, so they match the installed version. It finds them through the `camocado-toolbox` skill, which lives in this Repo, at `packages/repokit/skill/`, and changes with the packages it describes. A person installs it with the skills CLI, `vpx skills add camocado/toolbox`. `rk init` suggests that when it sets a Repo up, and `rk` does no more: which skills a Repo has is its owner's choice. The skill names no version and holds no docs, only where they are, so an installed copy goes stale only when a package is added. `rk` never writes to a Repo's `CLAUDE.md` or `AGENTS.md`: those are the operator's instructions to their agents, and a tool writing into them injects its own.

## Considered options

- **`rk` writes the skill and checks it**: `rk init` wrote it from a template, and `rk skill check`, run by `rk doctor`, kept it current. Built, then dropped before it merged. It needed a command, symlink resolution and an exception in `ai-doc check` for a file that rarely changes, a new Repo failed `rk doctor` until a person linked `.claude/skills`, and it reached only Repos with repokit.
- **The skill in each package's tarball**, linked from `node_modules` by `skills sync`: always the installed version, but `sync` skips a skill two packages ship, even when both copies are the same, so it takes a skill for each package or an `--exclude` from each person, and every clone has to run it.
- **The skill in `camocado/skills`**, with the operator's others ([ADR-0009](./0009-what-holds-elsewhere-goes-in-a-skill.md)): those are how the operator works anywhere. This one is about these packages, and has to change with them.
- **A block between markers in the Repo's `AGENTS.md`**, as vite-plus writes from its `AGENTS.template.md`, even if `rk init` asked first. An agent always has it in context, where it sees a skill only when the skill's description matches its task, but it writes into a file a person keeps by hand.
- **An `rk` command that prints the docs or their path**: versioned with the package, but an agent never runs a command it hasn't been told of, so it still needs a skill or an instruction, and it reaches only Repos with repokit installed.

## Consequences

- A Repo whose owner never installs the skill has agents that don't know of the Usage docs, and nothing reports it.
- The path the skill names, `node_modules/@camocado/<package>/ai-docs/+router.md`, is a contract every version keeps (it was `ROUTER.md`, then `index.md`, until routers were named `+router.md`, before any version shipped), and the release check reads it from installed tarballs.
- The skills CLI must offer this skill alone, though `.agents/skills/` holds many. The release check fails when it installs another.
