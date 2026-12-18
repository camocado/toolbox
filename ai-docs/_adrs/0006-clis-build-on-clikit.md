# CLIs build on CliKit; repokit is only its commands

CliKit is the core: CLI primitives, and contracts that reach the disk only through Effect's `FileSystem`. Those contracts include `DryRun` and confirmation, keeping a tool's output off stdout (`Subprocess`), the `Draft` service with its `FileSystem` layer and an in-memory one, JSON editing through the Draft, and `Findings` with a check that changes nothing unless given `--fix`. CliKit imports no platform package: the program provides the `FileSystem`, as `effect` defines `KeyValueStore` and its `layerFileSystem` in one module and the program chooses the platform. Its `repo` submodule, `@camocado/clikit/repo`, holds the primitives any CLI working in a Repo could use, whatever its conventions: the Repo and its packages, editing `package.json` and `tsconfig.json`, the dependency graph, the toolchain, and copying a template. repokit is a program: its commands, and the conventions they carry out. We chose this over growing repokit, so a second file-based CLI can build on the same primitives. It stays within ADR-0005: Effect's CLI has no dry run, confirmation, draft or check.

Amended in #113: the `FileSystem` layer and JSON editing were first a package of their own. They need only interfaces from `effect`, which CliKit already uses, so a separate package kept no dependency out of the core.

Amended in #95: the Repo primitives were first everything in repokit but its handlers and templates, planners, settings and publish fields included. Those are repokit's conventions, which another CLI would have to work around, so they went back. The line is now: a module belongs in `repo` only if a CLI with different conventions could use it unchanged. Moving one in later is cheap; taking one out after a Release breaks its users.

Amended in #176: the Repo primitives were first a package of their own beside CliKit, with CliKit as its peer, chosen over putting them in CliKit. That choice is reversed. They are CliKit's `repo` submodule now, as test support is its `testing` one. A CLI has one dependency and one import path; no second such package exists or is planned; and CliKit is `sideEffects: false` and its root leaves `repo` out, so a CLI that never imports `@camocado/clikit/repo` bundles none of it, which the release check proves.

Amended in #175: CliKit's `pack` submodule, `@camocado/clikit/pack`, holds the Vite+ Pack options a CLI builds with, which every CLI first held a copy of, as `rk.pack.ts`, that rk kept identical to its template. repokit is a CLI and can't be imported, and CliKit is what every CLI already depends on. `pack` reads the disk with `node:fs`, the one exception to CliKit importing no platform package: it runs only at build time, only a CLI's Vite config imports it, and CliKit is `sideEffects: false`, so no CLI's bundle holds it, which the release check proves of repokit's. Vite+ is an optional peer, for its types alone, so a CLI that never imports `pack` needn't have it.

## Consequences

- `repo` names no folder, scope, flag or command. A package carries the Workspace pattern that matched it, and the CLI decides what the pattern means.
- Each package manager is a module with one shape, and the CLI lists the ones it supports, so adding one changes no other module.
- A program that changes files without providing a `Draft` layer doesn't compile: the missing service is in its type.
- A program depends on CliKit alone for both, and on `effect` beside it: `effect` is CliKit's peer, so the two share one copy.
- An error lives with the code that raises it. CliKit owns the failure a check raises, `Subprocess`'s errors and `Json.InvalidJson`; `repo` owns the Repo's; programs own theirs.
- `pack` finds the CLI from the folder Pack runs in, the one its `entry` and `outDir` resolve against, so its options agree on one package; its plugin sets the allowlist in tsdown's `tsdownConfig` hook, which tsdown skips for a plugin loaded through `fromVite`.
- Spawning a process stays Effect's. CliKit's `Subprocess` only keeps a tool's output off stdout, which carries the Result.
