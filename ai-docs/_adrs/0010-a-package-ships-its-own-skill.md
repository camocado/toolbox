# A Public package ships its own skill, linked into a Repo by `skills sync`

What an agent needs to use a Public package in another Repo is in that package's Package skill: `camocado-clikit` in CliKit, `camocado-repokit` in repokit. Each is written in its package, at `skills/<name>/`, and ships in the tarball as it is written. `skills sync`, from the skills CLI, links it from `node_modules` into the Repo's skills folders, so an agent always reads the skill of the installed version, even after an upgrade with no new sync. A person runs `skills sync`, or has the Repo's `prepare` script run it. `rk init` suggests it when the repokit skill isn't there, and `rk` does no more: which skills a Repo has is its owner's choice. `rk` never writes to a Repo's `CLAUDE.md` or `AGENTS.md`: those are the operator's instructions to their agents, and a tool writing into them injects its own.

A package has a skill only when its README isn't enough. `@camocado/oxlint` has none: its rules' messages name their fixes, and the two skills point to its README.

## Considered options

- **Docs in each package's `ai-docs/`, and one `camocado-toolbox` skill that says where they are**, installed with `skills add`: built, then dropped before any Release. The docs matched the installed version, but it took a router and a glossary for each package, a skill to find them, and rules in `rk` that held every Public package to that layout.
- **Skills that `skills add` copies from this Repo**: nothing to ship, but a copy matches whatever `main` held when it was installed, not the installed package.
- **One root folder for every skill**: a single place to look, but npm packs only what is in a package's own folder, so each build would have to copy its skill in.
- **A `postinstall` script that says to update the skills**: pnpm doesn't run a dependency's scripts unless the Repo approves them, and fails the install with `ERR_PNPM_IGNORED_BUILDS` until it does.
- **`rk` writes the skill and checks it**: needs a command and exceptions in the checks, and reaches only Repos with repokit.
- **A block between markers in the Repo's `AGENTS.md`**, as vite-plus writes: always in an agent's context, but it writes into a file a person keeps by hand.

## Consequences

- A fresh clone has no Package skills until `skills sync` runs, and nothing reports it. A `prepare` script covers that.
- `skills sync` installs neither of two skills with the same name, so each skill is in one package, and its name starts with `camocado-`.
- `skills-lock.json` records each skill's version and a hash of its content, and in CI `skills sync` fails when they differ. `pnpm add` leaves the lock behind, so a Repo that syncs in CI has to sync and commit the lock after an upgrade.
- This Repo syncs its own two skills, which link to their source. Editing one makes the lock stale, so its `prepare` script passes `--no-frozen-lockfile`.
