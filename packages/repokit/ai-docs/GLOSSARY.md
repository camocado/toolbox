# @camocado/repokit

## Language

### The Repo

**Repo**:
The repository `rk` works in: one root, marked by `.rk/settings.json`, its packages, and how they depend on each other.
_Avoid_: workspace, monorepo, project

**Workspace pattern**:
One of the folder patterns a Repo lists its packages with in `pnpm-workspace.yaml`, such as `packages/*`.
_Avoid_: glob, package folder

**Repo dependency**:
One package of a Repo depending on another package of the same Repo, declared with the `workspace:` protocol rather than a version from npm.
_Avoid_: workspace dependency, local dependency, internal dependency

**Catalog**:
A named list of dependency versions in `pnpm-workspace.yaml`, which a package refers to as `catalog:<name>`. The `peers` one holds the ranges Libraries give their consumers.
_Avoid_: version list

### Packages

**App**:
A package under `apps/`: it is deployed, never published, and nothing depends on it.
_Avoid_: application, service

**Library**:
A package other code imports, through its `exports`.
_Avoid_: lib, module package

**CLI**:
A package that is only run, never imported: it has a `bin`, and its `exports` hold only `./package.json`.
_Avoid_: tool, binary, executable

**Public package**:
A package published to npm under the Public scope, so other Repos can install it: one without `"private": true`.
_Avoid_: published package, external package

**Private package**:
A package with `"private": true`, used only inside its Repo and named under the Private scope.
_Avoid_: internal package, local package

**Public scope**:
The npm scope a Repo's Public packages publish under: `publicScope` in `.rk/settings.json`.
_Avoid_: npm scope, publish scope

**Private scope**:
The npm scope a Repo's Private packages are named under: `privateScope` in `.rk/settings.json`.
_Avoid_: workspace scope, internal scope

**Starter**:
The starting source and tests `rk pkg add` copies into a new package of one kind.
_Avoid_: template, scaffold, boilerplate

**Stub**:
The file a public CLI's `bin` runs, `bin/bin.mjs`, which starts its bundle.
_Avoid_: launcher, wrapper

**Build reference**:
An entry in a public Library's `tsconfig.build.json` for a public package it builds against.
_Avoid_: project reference

### Docs

**AI docs**:
The Markdown files that tell agents about a Repo and its Public packages: those in `ai-docs/`, in each package's own `ai-docs/`, and in `work/`.
_Avoid_: agent docs, knowledge base

**Usage docs**:
The AI docs a Public package ships, in its own `ai-docs/`, for agents using it in another Repo.
_Avoid_: consumer docs

**Router**:
A folder of AI docs' `+router.md`, which says what is in the folder and when to open each.
_Avoid_: index, table of contents

**Router block**:
The part of a Router between `<!-- router -->` and `<!-- /router -->`, which holds its entries and nothing else.
_Avoid_: list, section

**Area**:
A part of a Repo's work outside the code, such as `finance`, in `work/<area>/`, with AI docs, an inbox, an outbox and a temp folder of its own.
_Avoid_: domain, section

### Output

**Result**:
What a command gives back when it succeeds: text, or one JSON value under `--json`. A failure is never a Result.
_Avoid_: output, response

**Check**:
A command that changes nothing and fails listing every Finding, such as `rk doctor`. Those that take `--fix` then fix what they can, and fail only on what is left.
_Avoid_: lint, verify

**Rule**:
One thing a Check looks for, with the problem its Findings give.
_Avoid_: condition, validation

**Dry run**:
A run given `--dry-run`, which writes and runs nothing, and gives the Result the real run would.
_Avoid_: preview, simulation

**Finding**:
What is wrong at a location, and its fix: one `--fix` makes, one a person has to, or none given when `rk` can't tell.
_Avoid_: issue, diagnostic, violation
