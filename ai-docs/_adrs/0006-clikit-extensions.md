# CLIs build on CliKit and its extensions; repokit is only its commands

CliKit is the core: CLI primitives, and contracts that reach the disk only through Effect's `FileSystem`. Those contracts include `DryRun` and confirmation, keeping a tool's output off stdout (`Subprocess`), the `Draft` service with its `FileSystem` layer and an in-memory one, JSON editing through the Draft, and `Findings` with a check that changes nothing unless given `--fix`. The core imports no platform package: the program provides the `FileSystem`, as `effect` defines `KeyValueStore` and its `layerFileSystem` in one module and the program chooses the platform. One extension builds on it: `clikit-repo` holds the primitives for working in a pnpm monorepo, with its planners requiring only core's `Draft`. repokit is a program of commands that provides `Draft.layerFileSystem`. We chose this over growing repokit, so a second file-based CLI can build on the same primitives, and over putting the repo code in CliKit, which stays within ADR-0005: Effect's CLI has no dry run, confirmation, draft or check.

Amended in #113: the `FileSystem` layer and JSON editing were first an extension of their own. They need only interfaces from `effect`, which CliKit already uses, so a separate package kept no dependency out of the core.

## Consequences

- A program that runs a planner without providing a `Draft` layer doesn't compile: the missing service is in its type.
- Extensions list what they build on as peer dependencies, so a CLI gets one copy of each; programs list them as dependencies.
- An error lives with the code that raises it. Core owns the failure a check raises, `Subprocess`'s errors and `Json.InvalidJson`; extensions and programs own theirs.
- Spawning a process stays Effect's. CliKit's `Subprocess` only keeps a tool's output off stdout, which carries the Result.
