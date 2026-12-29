# Commands on CliKit

A CLI runs on Effect's own `Command.run`, with `CliKit.withRunMode` last on the root command and `CliKit.layer` around it: the example is in `CliKit.ts`. Effect owns help, parse errors, exit codes and interruption, and CliKit keeps them as they are ([ADR-0004](../_adrs/0004-clikit-extends-effect-cli-only-where-effect-cant.md)). `--wizard` and `--log-level` are left out of the built-in flags: `--wizard` is a second way to prompt ([ADR-0001](../_adrs/0001-one-prompting-mechanism.md)).

## The entry point

An entry point ends in `NodeRuntime.runMain(CliKit.runMainOptions)`: `rk`'s, the CLI Starter's, the `todo` example's and the one in CliKit's README. Keep the four alike. The doc comment on `runMainOptions` says what it prints where.

This departs from the `typescript-effect` skill's `references/CLI.md`, which has a bare `runMain`, and extensions only as global flags and a layer:

- **Why not a layer**: `runMain` logs outside the program, so nothing `CliKit.layer` provides reaches that log.
- **Why not a runner**: CliKit imports no platform package, so it can't call `runMain`, and running stays Effect's.

## Errors

In the form [EFFECT-PATTERNS.md](../EFFECT-PATTERNS.md) gives, with `CliKitError.ts` as the example. A message getter can't read a service, so:

- **Paths**: an error keeps them absolute in its fields, and CliKit strips the root from the message Effect prints (`internal/formatter.ts`). A path outside the root stays absolute, and so does a command an error suggests.
- **A command to suggest**: a command that suggests one of its own builds it when it raises the error, and stores it as a field.
- **A failure of `CliKit.layer` itself**: the layer goes around `Command.run`, which prints only what fails inside it, so the layer prints its own error, in Effect's form (`printError` in `internal/formatter.ts`). There is one, `CurrentFolderDeleted`. A CLI's own services go on its commands instead, where Effect prints what they fail with.

## Output

- **A status tag** is lowercase, not bold, and takes the meaning of the change it reports, so `[removed]` is the red of a dry run's `remove`. `caution` is orange and `info` light blue, so a warning never looks like a change, nor an instruction like a name.
- **Help examples** come from the command path. A root command whose examples would only repeat its subcommands has none.
- **Results** read `CliKit.Root` to show paths relative to it in text; JSON keeps every path absolute.

## Dry runs

`DryRun` has no default, because a missing one would make real changes during what was meant as a preview. So code that reads it, `Confirmation.confirm` included, has `DryRun` in its type, and a command that forgets `DryRun.provide` doesn't compile. A command with no dry run that calls such code provides `false` with `Effect.provideService(DryRun.DryRun, false)`.
