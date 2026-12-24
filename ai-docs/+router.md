# AI Docs

What agents know about this repo and its code. Each entry says what it holds and when to open it.

A package with docs of its own has a folder here, with its own `+router.md`. What an agent needs to use a Public package in another Repo is in that package, in its README and, where that isn't enough, its Package skill, `skills/<name>/`, which ship with it ([ADR-0010](./_adrs/0010-a-package-ships-its-own-skill.md)); nothing here ships, and a package's folder here links to its skill, or to its README when it has none. TypeScript in a doc goes in a `.ts` file beside it, linked from the doc: `ai-docs/` is a workspace package, so `vpr check` typechecks and lints it. A package such code imports goes in `ai-docs/package.json`.

What holds outside this repo goes in a skill, not here ([ADR-0009](./_adrs/0009-what-holds-elsewhere-goes-in-a-skill.md)).

<!-- router -->
- [GLOSSARY.md](./GLOSSARY.md): terms specific to this repo. Read before naming a concept.
- [EFFECT-PATTERNS.md](./EFFECT-PATTERNS.md): which Effect file, and which file here, shows each Effect pattern: errors, type IDs, context keys, imports. Read before writing Effect code.
- [TESTING.md](./TESTING.md): where a test sits, what it checks, how a CLI is tested, how to run the checks, how to see what the built `rk` prints, and how test files and helpers are named. Read before writing, moving or removing a test, running the checks, or running the built `rk` by hand.
- [MODULES.md](./MODULES.md): how lint and `rk` hold modules to the `typescript` skill's rules on file names, imports and public types. Read before adding, moving or renaming a module.
- [clikit/](./clikit/+router.md): CliKit, the base for this repo's CLIs. Open before working on CliKit or on a CLI's commands.
- [repokit/](./repokit/+router.md): `rk` and this Repo's conventions it holds packages to. Open before working on repokit.
- [oxlint/](./oxlint/+router.md): the lint rules of `@camocado/oxlint`. Open before working on a rule.
- [_adrs/](./_adrs/): decisions that are hard to reverse, and why. Read those touching your work.
- [_tmp/](./_tmp/): throwaway files from agents' sessions, ignored by git. Put drafts and one-off scripts here; nothing in it is knowledge.
- [_outbox/](./_outbox/): finished files for a person to take and act on, ignored by git. Put one here when it is ready, and leave deleting it to the operator.
<!-- /router -->
