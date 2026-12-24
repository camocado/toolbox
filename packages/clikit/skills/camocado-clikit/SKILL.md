---
name: camocado-clikit
description: "Building a CLI on @camocado/clikit (CliKit) and Effect's effect/cli. Use when writing or testing a command, asking for input, changing files with a dry run, writing a check with --fix, or reading a Repo's packages."
---

# CliKit

`@camocado/clikit` is the base for a CLI on Effect's `effect/cli`. Effect parses the command line, prints help and errors, and runs the handler. CliKit adds what every command needs, so people, agents and CI can all run the CLI:

- **A run mode for every command**: `--json` prints the command's Result, what it gives back when it succeeds, as one JSON value, and `--no-input` never asks.
- **Questions** that ask for a flag or argument only when it wasn't given, and only when someone can answer.
- **A Draft of file changes**, which gives every command that changes files a `--dry-run` that shows what a real run would do.
- **Checks**, which change nothing and fail listing what is wrong, and fix what they can under `--fix`.

The examples here are one small CLI, `todo`, which keeps a list of tasks in `todo.json`. It is a package of its own, laid out as a CLI on CliKit is, in [examples/todo/](examples/todo/README.md):

- `src/Cli.ts`, the root command, and `src/bin.ts`, which runs it on Node;
- `src/commands/`, one module per command, each named for it in PascalCase, such as `Remove.ts`;
- `src/internal/`, what the commands share and nothing outside them imports, each module named in camelCase, such as `tasks.ts`;
- `test/`, which runs the CLI as a person does.

Each file is commented where it does something CliKit asks of it.

For a whole CLI on CliKit, with many commands, a Repo, checks and its tests, read repokit's source on GitHub: [packages/repokit](https://github.com/camocado/toolbox/tree/main/packages/repokit). Its commands are in `src/commands/`, and `test/commands.test.ts` runs them over a Repo in memory.

## Before you start

- **Read the README**, `node_modules/@camocado/clikit/README.md`: how to install CliKit, and a whole CLI in one file.
- **For exact APIs, read the doc comments** in `node_modules/@camocado/clikit/src/`, one file per module, such as `Draft.ts`. Each has examples that compile.
- **For Effect itself**, read `node_modules/effect/AGENTS.md`, written for the version installed.
- **When the Repo lints with `@camocado/oxlint`**, its README, `node_modules/@camocado/oxlint/README.md`, says what each rule catches.

`node_modules` is the one beside the `package.json` that lists the package: the root's, or that of the package you are working in.

## Rules for every command

- **A command is Effect's**: `Command.make`, `Flag`, `Argument` and `Command.run` are in `effect/cli`, and so are parsing, help, printing errors and exit codes.
- **Import each module by its own path**, such as `@camocado/clikit/Draft`. `repo/`, `pack/` and `testing/` are submodules, never in the root.
- **The handler returns its Result and prints nothing.** `Output.command` prints it, as text, or as JSON under `--json`, where stdout holds that one value, so a `Console.log` breaks it. A failure is never a Result.
- **Every error a person can cause sets `[CliError.userMessage]`**, with a plain-text message that says what to do. Without it, the error prints as a crash.
- **Every write goes through the Draft**, and so does every read of a file the run may have changed.
- **Ask only with `Ask`**, and give every Question a flag or argument that answers it.

## References

| Before you | Read |
| --- | --- |
| Start a CLI, write a command, return a Result, add an error, run another tool, or bundle the CLI | [references/COMMANDS.md](references/COMMANDS.md) |
| Ask for a value, or confirm before acting | [references/ASKING.md](references/ASKING.md) |
| Write or edit a file, add `--dry-run`, or write a check | [references/CHANGES.md](references/CHANGES.md) |
| Read a Repo's packages, manifests or dependency graph, list the files git keeps, install, run its tools, or copy a folder of files into it | [references/REPO.md](references/REPO.md) |
| Test the CLI | [references/TESTING.md](references/TESTING.md) |
