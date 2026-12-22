# CliKit

`packages/clikit`, the Public package `@camocado/clikit`, which this repo's CLIs are built on. Each module's doc comment is its reference, with examples `rk jsdoc check` keeps compiling: read the module first. These files hold what no one module says. The general practice is in the `typescript-effect` skill's `references/CLI.md`; read that before any of these.

<!-- router -->
- [PACKAGE.md](./PACKAGE.md): what the package exports, its Effect peer range and how to bump Effect, and what may go in it. Open before changing its exports or dependencies, or adding a module.
- [COMMANDS.md](./COMMANDS.md): what a command on CliKit gets from Effect and what from CliKit: errors, output, paths, dry runs. Open before writing or changing a command.
- [PROMPTING.md](./PROMPTING.md): asking for input. Open before a command asks anything.
- [CHANGES.md](./CHANGES.md): changing files through the Draft, editing JSON, and checks with `--fix`. Open before a command writes a file or checks anything.
- [REPO.md](./REPO.md): the `repo` submodule, primitives for a CLI that works in a Repo. Open before changing `src/repo/` or deciding whether code belongs there.
- [Usage docs](../../packages/clikit/ai-docs/+router.md): CliKit's, in the package, which ship with it, for agents using it in another Repo. Open before changing what a module promises, and keep them in step.
- [camocado-clikit](../../packages/clikit/skills/camocado-clikit/SKILL.md): CliKit's Package skill, which ships with it, for agents building a CLI on it in another Repo, with its examples. Open before changing what a module promises, and keep it in step.
<!-- /router -->
