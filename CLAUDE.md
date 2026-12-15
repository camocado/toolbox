# This repo

A pnpm monorepo on Effect 4, Vite+ and TypeScript 7, for the operator's own use.

Decide for this repo alone. Until its packages have a first Release, leave other repos out of
questions, trade-offs and tickets.

## Layout

| Path | Holds |
| --- | --- |
| `ai-docs/` | AI docs: routers, glossaries, ADRs, and overrides to the shared skills |
| `apps/*` | deployable applications |
| `packages/*` | libraries: private ones under `@repo/*`, Public packages under `@camocado/*` |
| `packages/clikit` | `@camocado/clikit`, CliKit, the base this repo's CLIs are built on, changing files through the Draft included |
| `packages/clikit-repo` | `@camocado/clikit-repo`, primitives for any CLI that works in a Repo: its packages, `package.json` and `tsconfig.json`, the dependency graph, its tools and templates |
| `packages/repokit` | `@camocado/repokit`, repokit, the `rk` CLI that manages this repo, and the templates its commands copy |
| `packages/oxlint-plugin` | `@camocado/oxlint`, this repo's own lint rules, as the `camocado` plugin; `oxlint.config.ts` extends its `recommended` config |
| `packages/release-check` | the release check: the Public packages packed, installed into a throwaway Repo and run from `node_modules`, as a `vp test` suite |
| `tsconfig.base.json` | the shared compiler rules every project extends by relative path |
| `tsdown.shared.ts` | the build every CLI's `tsdown.config.ts` calls, written and kept by `rk` from repokit's templates |
| `scratchpad/` | throwaway playground, outside the conventions |

## AI docs

AI docs live in `ai-docs/`. Start every session at [ai-docs/ROUTER.md](./ai-docs/ROUTER.md).

## Running rk

Help and errors suggest commands as `rk …`. Run them as `vp exec rk …`, from anywhere in the repo, or `vpr rk …` from its root.

`rk` runs its bundle, so run `vpr build` after changing repokit, clikit or clikit-repo; `vpr check` builds first.
