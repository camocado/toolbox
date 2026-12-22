# Writing a command

A command is Effect's: `Command.make`, `Flag`, `Argument`, `Command.withDescription`, `Command.withExamples`, run by `Command.run`. Look for those in `effect/cli`, not here. The [README's CLI](../README.md#a-small-cli) shows how a CLI is put together, and [todoRemove.ts](./todoRemove.ts) a fuller command.

## Who does what

Effect keeps these, so leave them to it:

- **Parsing**: it reports a command line that doesn't parse, with help.
- **Help**, `--version` and shell completions.
- **Printing errors**: one that has a `userMessage` prints under `ERROR`, on stderr.
- **Exit codes**: 0, 130 when interrupted, and 1 for a failure, unless the error sets `Runtime.errorExitCode`. Set that only when a caller acts on the code.

The [README](../README.md) lists what CliKit adds. It leaves out Effect's `--wizard` and `--log-level`.

## Which module to read

| To | Read |
| --- | --- |
| Start a CLI, or find its Root | `CliKit` |
| Print a Result, and Advice after it | `Output` |
| Colour a Result's text by its Meaning | `Style` |
| Ask for a missing value | `Ask`, and [ASKING.md](./ASKING.md) |
| Confirm before acting | `Confirmation`, and [ASKING.md](./ASKING.md) |
| Change the blank lines and separator around Questions | `Spacing` |
| Change files, or run something once they are written | `Draft`, and [CHANGES.md](./CHANGES.md) |
| Edit a JSON file and keep its comments | `Json` |
| Add `--dry-run` | `DryRun` |
| Check, with `--fix` | `Check` and `Findings`, and [CHANGES.md](./CHANGES.md) |
| Run another tool | `Subprocess` |
| Recognise CliKit's own errors | `CliKitError` |
| Read the packages, manifests or dependency graph of a Repo | `repo/Repo`, `repo/PackageJson`, `repo/TsConfig`, `repo/DependencyGraph` |
| Install, or run a tool the Repo has | `repo/Toolchain`, given `repo/VitePlus` or `repo/Pnpm` |
| Copy a folder of files the CLI ships | `repo/Template` |
| Bundle the CLI | `pack/Pack` |
| Test it | `testing/TestCli`, `testing/TestDraft` |

## Putting the CLI together

- **`CliKit.withRunMode` goes last on the root command**, so its flags reach every subcommand. A command that asks doesn't compile without it.
- **The CLI's own services go on the root command, with `Command.provide`**, as `Draft.layerFileSystem` does. A failure building one then prints like any other error.
- **`CliKit.layer` and the platform go around the program `Command.run` returns.** Give it a `rootMarker` when the CLI works on a project from anywhere inside it. Without one, the Root is wherever the CLI was run.

## Results

- **Return the Result and print nothing in the handler.** `Output.command` prints it once. A `Console.log` in a handler breaks `--json`, whose stdout holds one JSON value.
- **A command that can end in more than one way returns a tagged union**, a case for each, as `RemoveResult` does in [todoRemove.ts](./todoRemove.ts), so `--json` tells them apart.
- **What to do next is Advice**, given to `Output.command` as `advice`, so it goes to stderr after the Result.
- **Paths are absolute in the Result, and relative to `CliKit.Root` in its text.**
- **Run other tools with `Subprocess`**: `run` shows their output on stderr, and `output` gives it to the handler. A process that inherits the CLI's stdout writes into the Result.

## Errors

- **Set `[CliError.userMessage]`** on every error a person can cause, as `TaskNotFound` does in [todoRemove.ts](./todoRemove.ts). An error without it prints as a crash, with a stack trace.
- **That includes Effect's own errors.** A Draft fails with Effect's `PlatformError`, which has no `userMessage`: check that a file is there before you read it, or map the error to one of the CLI's own.
- **The message is plain text**, never styled, and enough to act on alone: name the choices there are.
- **Keep paths in the error's fields absolute.** CliKit takes the Root off when it prints the message.
- **A failure is text on stderr, under `--json` too.** Don't put errors in the Result for a program to read: it reads the exit code first.

## Tests

[test/todo.test.ts](./test/todo.test.ts) runs a CLI with `TestCli.run`, as its entry point does.

- **Give the platform to the tests, never to the program**: on the program, it takes the place of the scripted terminal and arguments.
- **A run that fails doesn't fail the test**, so assert on `code`.
- **Without `terminal`, nobody can answer**, which tests a refusal. With one, keys are queued before the run, and a Question left once they run out ends the run as Ctrl-C does.
