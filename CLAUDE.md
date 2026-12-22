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
| `packages/clikit` | `@camocado/clikit`, CliKit, the base this repo's CLIs are built on, changing files through the Draft included, and, as `@camocado/clikit/repo`, primitives for any CLI that works in a Repo: its packages, `package.json` and `tsconfig.json`, the dependency graph, its tools and templates |
| `packages/repokit` | `@camocado/repokit`, repokit, the `rk` CLI that manages this repo, and the files its commands copy |
| `packages/oxlint` | `@camocado/oxlint`, this repo's own lint rules, as the `camocado` plugin, which `oxlint.config.ts` extends through its `recommended` config, and the pieces that config is built from |
| `packages/*/skills/` | the Package skills CliKit and repokit ship, `camocado-clikit` with its `todo` example, and `camocado-repokit`, which `skills sync` links into `.agents/skills/` |
| `packages/release-check` | the release check: the Public packages packed, installed into a throwaway Repo and run from `node_modules`, the toolbox skill installed with the skills CLI, and the Package skills synced from the tarballs, as a `vp test` suite |
| `tsconfig.base.json` | the shared compiler rules every project extends by relative path |
| `packages/repokit/templates/starters/` | the Starters `rk pkg add` copies, one for each kind of package |
| `packages/repokit/templates/build/` | a CLI's Pack options, starting Vite config and launcher, which `rk` writes |
| `packages/repokit/skill/` | the `camocado-toolbox` skill other Repos install with `vpx skills add camocado/toolbox`, which `.claude-plugin/marketplace.json` declares |
| `scratchpad/` | throwaway playground, outside the conventions |

## AI docs

AI docs live in `ai-docs/`. Start every session at [ai-docs/+router.md](./ai-docs/+router.md).

## Running rk

Help and errors suggest commands as `rk …`. Run them as `vp exec rk …`, from anywhere in the repo, or `vpr rk …` from its root.

`rk` runs its bundle, so run `vpr build` after changing repokit or clikit; `vpr check` builds first.
