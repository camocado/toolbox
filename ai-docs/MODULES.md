# Modules

Adds to `references/MODULES.md` in the `typescript` skill.

## File names

A module's file name says whether it is public:

- **Public**: PascalCase, named for its namespace. `src/Draft.ts`, imported as `Draft`.
- **Internal**, anywhere under `internal/`: camelCase, as Effect's internal modules are, even when it holds a service or is imported as a namespace. `src/internal/repo/repoError.ts`, imported as `RepoError`. A folder under `internal/` is camelCase too, which lint doesn't check.

A module that moves into or out of `internal/` is renamed to match, and so is its test: [TESTING.md](./TESTING.md) says how tests and helpers are named.

Entry points, `index.ts` and `bin.ts`, stay lowercase.

`@camocado/oxlint` isn't Effect code, so none of this holds for it: every file in it is kebab-case, as its rules' are, named for their IDs, and its tests and helpers too. It exports one entry point, `index.ts`, and everything a consumer imports is exported from there.

`unicorn/filename-case`, set up by folder in the `recommended` config of `@camocado/oxlint`, enforces the two cases.

## Imports

`camocado/namespace-imports` in `@camocado/oxlint` enforces the skill's import rule inside a package. It reports a file that takes more than one export by name from a module, types included and however many imports they are split over, and one that takes any by name from a module it also imports as a namespace. It checks relative and `#` imports, but not of an `index` module: an entry point may export namespaces, as another package's root may. `typescript/consistent-type-imports`, on in this repo's own lint config, holds an import used only for its types to `import type`.

## The package boundary

`rk pkg check` keeps internal modules unreachable: a package that exports `./*` must block `./internal/*`, and `--fix` adds the block. So don't write the `BoundaryGuard` type the skill's `references/PACKAGES.md` describes: it stops guarding, silently, once the module it names is renamed.

## Public types name no internal one

Every export of an internal module carries `@internal`, and `stripInternal` leaves it out of the shipped `.d.ts`. So a public declaration whose type names one ships a reference to nothing. A type a public declaration names is API, and goes in a public module.

Before making one public, check the public type needs it. A type ID's property marks identity, as Effect's do: `readonly [TypeId]: typeof TypeId`, or a variance struct of phantom type parameters, never runtime data: see [EFFECT-PATTERNS.md](./EFFECT-PATTERNS.md). `Ask.Asked` once stored when its parameter is asked under its type ID, which made an internal type public; the annotation the command to run reads already holds that.

The tag goes on each export, never on the module's header: TypeScript reads a header comment as the first import's, and strips the import with it.

- `camocado/no-internal-in-public-types` in `@camocado/oxlint` reports an internal type written in a public module's exported declaration.
- The release check type-checks every shipped `.d.ts` with `skipLibCheck: false`, which also catches an inferred type and a stripped import.

## Public exports carry `@since`

`camocado/since-tags` in `@camocado/oxlint` holds a public module to the `typescript` skill's `references/COMMENTS.md`: its header, and each export's doc comment, carry `@since <major>.0.0`, the major version the export first ships in: `1.0.0`, `2.0.0`. An export added in a minor release still carries the major version it came in, never `1.2.0`. Re-exports count, and so does each overload signature. A `@since` with no version, a word for one, or a minor or patch version is reported too. It skips an export tagged `@internal`, class and interface members, and an overloaded function's implementation, which no editor shows.

It reads only Public Effect Libraries: published, since only they have versions to name, and listing `effect` in their `package.json`, since the format is Effect's. In each, it reads the public modules, as `Modules.moduleAt` finds them, and the entry points, `index.ts` at the root of `src/` or of a folder outside `internal/`, where each `export * as X` carries its own. Here that is `@camocado/clikit`. `@camocado/oxlint` isn't Effect code, and `@repo/*` packages never ship. The Library Starter carries the tags anyway, so a Library made from it can be made public as it is.

The header is the first doc comment above the first statement. When that statement is an export, the doc comment right above it is the export's own, so a module with no imports needs two.
