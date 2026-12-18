# Every Public package ships what it runs, and runs it here too

A Public package points at its compiled output in this Repo as well as on npm: a Library's `exports` and a CLI's `bin` lead to `dist/`, with no `publishConfig` swap, and `src/` ships beside it. The Repo's compiler emits a Library's JavaScript, declarations and maps per module so its `./*` export stays one-to-one. Vite+ Pack builds a CLI as one Node bundle containing its dependencies, Effect included. We chose this over running from source here (ADR-0002) because a mistake in what ships, such as an `exports` entry to a file the build never wrote, or a type broken only in the emitted `.d.ts`, now shows up the moment anything runs here, not first in the release check; and over per-module output for CLIs because loading Effect's modules one by one dominated startup: `rk --help` took 397 ms cold and 264 ms warm from `dist/`, 84 ms and 67 ms as one bundle, while bundling repokit but leaving its dependencies external saved only 5–10%.

## Considered Options

- **Bundle a CLI's own code, keep its dependencies external**, as a CLI must when the Repo's code shares its copy of them: 369 ms cold, since Effect's modules are most of the load. ADR-0008 keeps CLIs from needing it.
- **Vite+ Pack for Libraries** produced an extra JavaScript module, incomplete declaration maps and a downstream declaration check that bypassed CliKit's emitted types. A compiler-only Library build passed the release check and preserves those project references. [Build experiment](https://github.com/camocado/toolbox/issues/167#issuecomment-7754662065)

## Consequences

- A Public package builds before anything here uses it: `vpr build` builds in dependency order, `vpr check` and `vpr test` build first, and `vpr dev` watches. A CLI's committed `bin/<name>.mjs` stub says to build when `dist/` is missing, since pnpm links a bin before any build.
- A Library normal build cleans its generated outputs and emits in one cacheable task. Library and CLI watches emit in place so a CLI can keep reading its dependencies during a rebuild. Type-checking across Libraries reads the shipped declarations through compiler project references.
- Private packages never ship, so they don't build: their `exports` stay on `src/`, and a CLI bundles them from source.
- A CLI's Pack options are CliKit's, in `@camocado/clikit/pack` (ADR-0006), and its Vite config is its own, written once to use them. The bundle keeps the legal comments of the code inside it, and the build writes `THIRD_PARTY_NOTICES.md` beside the CLI's manifest, never into `dist/`: each package from `node_modules` the bundle holds code of, with its license. The Repo's own packages ship under the CLI's own license. Rolldown writes no such file, only the legal comments inline, so the Pack options add a step that writes it from the modules the bundle holds.
