# @camocado/clikit

The Usage docs of `@camocado/clikit`: CliKit, the base a CLI on Effect's `effect/cli` is built on. Its [README](../README.md) says what CliKit adds, how to install it, and shows a small CLI, `todo`: read it first. The examples here add commands to that CLI. Each module's doc comment is its reference, in `node_modules/@camocado/clikit/src/<Module>.ts`: read it before calling the module.

<!-- router -->
- [GLOSSARY.md](./GLOSSARY.md): the words CliKit's modules and messages use. Read before naming a concept in a CLI on CliKit.
- [COMMANDS.md](./COMMANDS.md): what a command gets from Effect and what from CliKit, which module to read for each task, and the rules for errors, output and tests. Read before writing or changing a command.
- [ASKING.md](./ASKING.md): run modes, questions and confirmations. Open before a command asks anything.
- [CHANGES.md](./CHANGES.md): changing files through the Draft, dry runs, JSON files, and checks with `--fix`. Open before a command writes a file or checks anything.
- [todoRemove.ts](./todoRemove.ts): a command that asks, confirms, changes a file, and has an error of its own.
- [todoCheck.ts](./todoCheck.ts): a check, with a rule `--fix` fixes and rules a person has to.
- [test/](./test/): `todo.test.ts`, the tests of both, in-process, with a scripted terminal and files in memory.
<!-- /router -->
