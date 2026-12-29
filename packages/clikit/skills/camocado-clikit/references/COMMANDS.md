# Commands

Starting a CLI, writing its commands, their Results and errors, and bundling it. [Cli.ts](../examples/todo/src/Cli.ts) makes the `todo` CLI's root command, [bin.ts](../examples/todo/src/bin.ts) runs it, [List.ts](../examples/todo/src/commands/List.ts) is a command with a Result and Advice after it, lines on what to do next, and [tasks.ts](../examples/todo/src/internal/tasks.ts) has an error of the CLI's own.

## Who does what

Effect keeps these, so leave them to it:

- **Parsing**: it reports a command line that doesn't parse, with help.
- **Help**, `--version` and shell completions. CliKit leaves out Effect's `--wizard` and `--log-level`.
- **Printing errors**: one that has a `userMessage` prints under `ERROR`, on stderr.
- **Exit codes**: 0, 130 when interrupted, and 1 for a failure, unless the error sets `Runtime.errorExitCode`. Set that only when a caller acts on the code.

## Which module to read

Each is a file in `node_modules/@camocado/clikit/src/`, such as `Draft.ts` or `testing/TestCli.ts`.

| To | Read |
| --- | --- |
| Start a CLI, or find the folder it shows paths from | `CliKit` |
| Print a Result, and what to do next after it | `Output` |
| Colour a Result's text by what it means | `Style` |
| Ask for a missing value, or confirm | `Ask` and `Confirmation`, and [ASKING.md](ASKING.md) |
| Change the blank lines around a run's Questions, and the line that closes them before the Result | `Spacing` |
| Change files, or run something once they are written | `Draft`, and [CHANGES.md](CHANGES.md) |
| Edit a JSON file and keep its comments | `Json` |
| Add `--dry-run` | `DryRun` |
| Check, with `--fix` | `Check` and `Findings`, and [CHANGES.md](CHANGES.md) |
| Run another tool | `Subprocess` |
| Recognise CliKit's own errors | `CliKitError` |
| Work in a Repo | the `repo/` modules, and [REPO.md](REPO.md) |
| Bundle the CLI | `pack/Pack` |
| Test it | `testing/TestCli`, `testing/TestDraft`, `testing/TestFileSystem` and `testing/TestToolchain`, and [TESTING.md](TESTING.md) |

## Putting the CLI together

- **`CliKit.withRunMode` goes last on the root command**, so its flags reach every subcommand. A command that asks doesn't compile without it.
- **A service whose layer can fail goes on the command that needs it, with `Command.provide`**, as the Repo does in [All.ts](../examples/todo/src/commands/All.ts), so its failure prints like any other error. The Draft goes in the entry point, beside `CliKit.layer`, as in [bin.ts](../examples/todo/src/bin.ts), so a test can give its own.
- **`CliKit.layer` and the platform go around the program `Command.run` returns**, in one `Effect.provide`. Keep the platform in the entry point alone, so a test can run the same commands on a scripted terminal.
- **The entry point runs the program with `NodeRuntime.runMain(CliKit.runMainOptions)`**, as in [bin.ts](../examples/todo/src/bin.ts). A bare `runMain` prints the trace of a defect, or of an error with no `userMessage`, on stdout, where a program reads the Result.
- **The Root is the folder the CLI shows paths relative to**: the one it was run in, or, given `CliKit.layer({ rootMarker })`, the nearest one holding that file, such as `pnpm-workspace.yaml`. Give a marker when the CLI works on a project from anywhere inside it. Read it as `CliKit.Root`. Run in a folder that has been deleted, the CLI says so and exits 1, whatever the command, `--help` included.

## Results

- **A command that can end in more than one way returns a tagged union**, a case for each, as `RemoveResult` does in [Remove.ts](../examples/todo/src/commands/Remove.ts), so `--json` tells them apart.
- **What to do next is Advice**: lines about the Result, given to `Output.command` as `advice`. They go to stderr, after the Result.
- **Style the text by what each piece means**, with `Style`: a name, an addition, a warning. Colour is off in a pipe and under `--json`.
- **Paths are absolute in the Result, and relative to the Root in its text.**
- **Run other tools with `Subprocess`**: `run` shows their output on stderr, and `output` gives it to the handler. A process that inherits the CLI's stdout writes into the Result. A tool that isn't installed, is killed, or exits with a failure fails with one of `CliKitError.ProcessFailed`, which print as they are.

## Errors

- **Every error a person can cause needs a `[CliError.userMessage]`, Effect's own included**, as `InvalidTasks` has in [tasks.ts](../examples/todo/src/internal/tasks.ts). A file read fails with Effect's `PlatformError`, which has no `userMessage`: check that a file is there before you read it, or map the error to one of the CLI's own.
- **The message is plain text**, never styled, and enough to act on alone: name the choices there are.
- **Keep paths in the error's fields absolute.** CliKit takes the Root off when it prints the message.
- **A failure is text on stderr, under `--json` too.** Leave errors out of the Result: a program reads the exit code first.

## Bundling

A CLI published to npm can ship as one bundle. `Pack.cli`, from `@camocado/clikit/pack/Pack`, is the Vite+ Pack options for it: one Node bundle from `src/bin.ts` to `dist/bin.mjs`, which holds only what the CLI's devDependencies reach, with the licenses of the code inside it written beside its manifest. The CLI's `vite.config.ts` gives them as its `pack`, and `vp pack` builds:

```ts
import * as Pack from "@camocado/clikit/pack/Pack";

export default { pack: Pack.cli };
```

`Pack` needs `vite-plus`, and nothing in the CLI's own code imports it.
