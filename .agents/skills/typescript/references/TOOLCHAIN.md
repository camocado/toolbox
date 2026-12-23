# Toolchain: Vite+

`package.json` lists the scripts and `vite.config.ts` lists the tasks under `run.tasks`. Read those for what exists; this skill covers what they cannot tell you.

## vpr runs the repo's, vp runs its own

`vpr <name>` (short for `vp run`) runs the repo's script or task of that name. `vp <name>` runs Vite+'s built-in of that name. When the two collide, the `r` selects the repo's, and the repo's version may wrap the built-in: a script like `effect-tsgo vp check` loads a plugin the bare built-in lacks, so `vp check` fails or checks less. Reach for `vpr` every time rather than tracking which names collide.

Run the tests with `vpr test` too: a bare `vp test` runs them under the global `vp`, whose version may keep pnpm in another folder and download it again. A test that runs the real `vp` or pnpm in a temporary repo gives that repo's root `package.json` the outer repo's `devEngines.packageManager` with `onFail: "ignore"`: without it, a cold cache sends pnpm to the registry, which can outlast a test's timeout.

Run a single TypeScript file with `vpx path/to/file.ts`. It handles enums, decorators, JSX and tsconfig `paths`, so a Vite+ repo needs no `tsx` or `ts-node`.

## Where a new command belongs

| | Lives in | Cached |
| --- | --- | --- |
| Quality commands: format, lint, typecheck, test | `package.json` scripts | yes |
| Operational commands: anything that changes the repo or talks to you | `vite.config.ts` → `run.tasks` | usually not |

Quality commands are pure functions of the source, so caching them is free. Operational ones change state or prompt, so caching them is wrong.

- **An interactive task sets `cache: false`.** The task runner captures output rather than attaching a TTY, so a cached command that prompts prints its prompt and exits silently, with no error.
- **A task and a script cannot share a name.** Vite Task refuses to load the graph, so moving a script to a task means deleting the script.

## Toolchain ownership

Vite+ installs and selects Node and manages pnpm, so install with `vp install`.

- **Node**: pinned in `.node-version`. Vite+ reads it first; pnpm ignores it and acts on `devEngines.runtime` instead, so a pin there would put two tools in charge of Node. `engines.node` is the consumer-facing support range, a different claim from the development pin.
- **pnpm**: pinned in `devEngines.packageManager`, with `pmOnFail: ignore` in `pnpm-workspace.yaml` so pnpm never switches versions itself and Vite+ stays the single owner.
- **Platform binaries**: `vite-plus`, `@effect/tsgo` and `tsrs` ship a native build for each OS, CPU and libc, and pnpm installs only those `supportedArchitectures` in `pnpm-workspace.yaml` lists. List `current` in each of `os`, `cpu` and `libc`, so any machine that installs, a CI runner included, gets its own build, beside the platforms of every machine that shares the same `node_modules`, such as a Mac and the Linux sandbox that mounts its folder. An install that fails fetching a native build, or a tool that won't start, means the lists leave out this machine.

## Lint config

Lint rules live in a root `oxlint.config.ts` that `vite.config.ts` imports as its `lint` block, so the CLI and the editor read the same rules: an editor runs plain Oxlint, which cannot read `vite.config.ts`. Type it with `import type { OxlintConfig } from "vite-plus/lint"`; importing from `oxlint` fails in the editor, since `oxlint` is only a dependency of `vite-plus`.

A `lint` block in a nested package's `vite.config.ts` is ignored by the workspace run. It applies only to `vp lint` run inside that directory, so scope a rule by path through `overrides` with a `files` glob in the root config.

Oxlint warnings do not fail the check. A rule that must block is set to `"error"`.

Import cycles block: the root config enables the `import` plugin and sets `import/no-cycle` to `"error"`. A repo without it adds both.

[Import paths](./MODULES.md#import-paths) block too. `@camocado/oxlint`'s `recommended` config holds them, with `camocado/library-imports-by-name`, `no-relative-src-imports`, `no-subpath-imports-in-src` and `no-internal-imports`, whose disable comment, one for each import, is where a test gives its reason. A repo that doesn't extend it adds two `overrides` entries that set `no-restricted-imports` to `"error"`: for test files, on a relative import into `src/`, and for `src/` files, on `#src/`.
