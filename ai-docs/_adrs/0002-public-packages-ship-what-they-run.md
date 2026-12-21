# Every Public package runs the same build here as on npm

A Public package's `exports` and `bin` lead to its build in `dist/`, in this Repo and on npm alike, with `src/` shipped beside it. Node doesn't strip types under `node_modules`, so a published package needs a build, and running that build here shows a mistake in it the first time anything runs. The alternative, running from source here and swapping in `dist/` through `publishConfig` when packing, needs no build while developing, but hides such a mistake until the package is installed.

A CLI builds to one bundle with every dependency inside, Effect included. A Library builds to one file per module, so each `./*` subpath stays one module. Loading Effect's modules one by one dominates a CLI's start: `rk --help` took 397 ms cold as separate modules and 84 ms as one bundle.

## Considered options

- **A CLI's bundle with its dependencies external** took 369 ms cold, since Effect's modules are most of the load.
- **Vite+ Pack for Libraries** gave an extra JavaScript module and incomplete declaration maps, so the Repo's compiler builds them.

## Consequences

- A Public package is built before anything here uses it.
- Private packages never ship, so they don't build and run from source.
- A bundled CLI has its own copy of Effect, so it can't share Effect objects with a Repo's code: `instanceof`, `Schema.is` and service lookups fail between two copies, without an error.
- Pack with pnpm, never npm, which leaves `workspace:` and `catalog:` ranges as they are.

[repokit/PACKAGES.md](../repokit/PACKAGES.md) has how each kind is built.
