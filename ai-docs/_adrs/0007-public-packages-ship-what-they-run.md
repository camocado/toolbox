# Every Public package ships what it runs, and runs it here too

A Public package points at its compiled output in this Repo as well as on npm: a Library's `exports` and a CLI's `bin` lead to `dist/`, with no `publishConfig` swap, and `src/` ships beside it. A Library is tsdown's per-module JavaScript, one file for each of its modules so `./*` subpaths stay one-to-one, plus declarations and declaration maps from the Repo's compiler (`<tsCompiler> -b`, declarations only). A CLI is one tsdown bundle with every dependency inside, Effect included, so it installs with none. We chose this over running from source here (ADR-0002) because a mistake in what ships, such as an `exports` entry to a file the build never wrote, or a type broken only in the emitted `.d.ts`, now shows up the moment anything runs here, not first in the release check; and over per-module output for CLIs because loading Effect's modules one by one dominated startup: `rk --help` took 397 ms cold and 264 ms warm from `dist/`, 84 ms and 67 ms as one bundle, while bundling repokit but leaving its dependencies external saved only 5–10%.

## Considered Options

- **Bundle a CLI's own code, keep its dependencies external**, as a CLI must when the Repo's code shares its copy of them: 369 ms cold, since Effect's modules are most of the load. ADR-0008 keeps CLIs from needing it.
- **tsdown's own declarations**: they need `typescript`'s tsc or `isolatedDeclarations`, and this Repo has neither, so the compiler writes them.

## Consequences

- A Public package builds before anything here uses it: `vpr build` builds in dependency order, `vpr check` and `vpr test` build first, and `vpr dev` watches. A CLI's committed `bin/<name>.mjs` stub says to build when `dist/` is missing, since pnpm links a bin before any build.
- Type-checking across packages reads the shipped `.d.ts`, with no custom condition pointing at `src/`.
- Private packages never ship, so they don't build: their `exports` stay on `src/`, and a CLI bundles them from source.
- A CLI's bundle carries others' code, so it ships a licenses file for every dependency inside it.
