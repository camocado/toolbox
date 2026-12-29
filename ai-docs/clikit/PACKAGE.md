# The package

## Exports

The root re-exports each module as a namespace, and each is also its own path. This Repo imports each by its own path ([EFFECT-PATTERNS.md](../EFFECT-PATTERNS.md)): `"sideEffects": false` lets a bundler drop what a CLI doesn't use, but Node, running a test or a private CLI unbundled, loads every module the root exports.

Three submodules sit outside the root, each with an `index.ts` of its own, so a CLI that never imports one carries none of it:

- `testing`: `TestCli`, `TestDraft`, `TestFileSystem`, `TestGit`, `TestToolchain` and `TestPnpm`, as `effect/testing` is.
- `repo`: see [REPO.md](./REPO.md). The release check builds a CLI without it to prove it bundles none of it.
- `pack`: `Pack.cli`, the Pack options a CLI's Vite config imports. It is the one place CliKit reads the disk with `node:fs`.

It runs from `dist/` here as on npm, and ships its source beside its maps ([ADR-0002](../_adrs/0002-public-packages-ship-what-they-run.md)).

## Effect, a peer

`effect` is a peer at `catalog:peers`, `~` the installed version, so a CLI and CliKit share one Effect. The range is one minor wide, the one the tests run against: `effect/cli` is marked unstable, its public API included, so a later minor may break CliKit before any test of ours has run on it.

- **To bump Effect**, change its version in the `effect` catalog and its range in the `peers` catalog of `pnpm-workspace.yaml` in one change, once the tests and the release check pass on it. The Release notes it. A patch the range already allows needs only the first.
- **A wider range** needs CI to run the tests at both ends of it.
- **Not `catalog:effect`**, which would publish an exact peer. pnpm writes the range from `peers` into the packed manifest.

## Compatibility

Nothing has been released, so nothing outside this Repo depends on a Public package. Until the first Release, change their APIs freely: no shims, no deprecations, and no weighing a design by what it would break. A breaking change still takes a `minor` changeset ([ADR-0003](../_adrs/0003-public-packages-share-one-version.md)).

## The boundary

CliKit depends on nothing in the Repo, and imports no platform package: a program provides the platform. Two rules in `@camocado/oxlint` hold every package to its boundary: a relative import never leaves its package, and a file imports only what its `package.json` lists, with a published package's `src/` taking a devDependency for its types alone (`no-extraneous-dependencies`, ours until oxlint has its own).
