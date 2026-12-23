# Modules

How this repo enforces the `typescript` skill's `references/MODULES.md`, `PACKAGES.md` and `COMMENTS.md`, and where it departs from them.

## File names

The skill's case rule, public PascalCase and internal camelCase, is enforced by `unicorn/filename-case`, set up by folder in the `recommended` config of `@camocado/oxlint`. A folder under `internal/` is camelCase too, which lint doesn't check. Tests are named after their module: [TESTING.md](./TESTING.md).

`@camocado/oxlint` is the exception: every file in its `src/` and `test/` is kebab-case, so a rule's module and test are named for the rule's ID. That is a choice, not something oxlint needs: it loads the plugin from the package's entry point and takes each ID from the plugin's `rules`, so it never sees a file name. Checked on oxlint 1.98.0, with every file renamed.

Its `internal/` holds what any package's does: `rules/`, since a consumer names a rule by its ID and never its module, and the helpers the rules share. It exports one entry point, `index.ts`, and everything a consumer imports comes from there.

## Imports

`camocado/namespace-imports` enforces the skill's import rule inside a package. It reports a file that takes more than one export by name from a module, types included and however many imports they are split over, and one that takes any by name from a module it also imports as a namespace. It checks relative and `#` imports, but not of an `index` module: an entry point may export namespaces, as another package's root may. Another package's modules are held to it by `effecttsgo/prefer-namespace-import` ([EFFECT-PATTERNS.md](./EFFECT-PATTERNS.md)).

A module in `src/` imports another by its relative path, and a test imports `src/` as `#src/<path>`, or a Library's public modules by the package's name ([TESTING.md](./TESTING.md)). `camocado/no-subpath-imports-in-src` holds the first, and `camocado/no-relative-src-imports` and `camocado/library-imports-by-name` the second. They take the place of the two `no-restricted-imports` overrides the `typescript` skill's `references/TOOLCHAIN.md` says to add: don't add those here. A config that sets `no-restricted-imports` for itself drops the patterns of the one it extends, which a rule of their own can't lose.

`typescript/consistent-type-imports` holds an import used only for its types to `import type`.

## The package boundary

`rk pkg check` keeps internal modules unreachable: a package that exports `./*` must block `./internal/*`, and the `internal/` of each source folder, such as `./repo/internal/*`. `--fix` adds the blocks.

## Public types name no internal one

The build strips `@internal` declarations from the `.d.ts` files it writes, so a public one that names one would ship a reference to nothing: an error for a consumer, or `any` under `skipLibCheck`.

- `rk dts check`, which `rk doctor` and so `vpr check` run, type-checks every `.d.ts` in each public Library's `dist/` with `skipLibCheck: false`, inferred types included. It reads the build, so build first.
- The release check does the same to the packages as npm ships them.

No lint rule covers it: syntax doesn't show what the compiler will emit. Nothing checks a CLI or a private Library, which ship no types.

## Public exports carry `@since`

`camocado/since-tags` holds a public module's header, every export's doc comment, each re-export and each overload signature to `@since <major>.0.0`, the major version the export first ships in: one added in a minor release still carries `1.0.0`. It skips an export tagged `@internal`, class and interface members, and an overloaded function's implementation, which no editor shows. A header above a declaration that isn't exported needs a blank line after it: without one, the comment is that declaration's.

It reads only Public Libraries, whatever they are written in: published, since only they have versions to name, and Libraries, since only theirs are imported, so a CLI or an app needs none. Here that is `@camocado/clikit` and `@camocado/oxlint`. Files outside `src/`, such as the examples in a Package skill, are never read. In each Library, it reads the public modules, as `Modules.moduleAt` finds them, and the entry points, where each `export * as X` carries its own. The Library Starter carries the tags anyway, so a Library made from it can be made public as it is.
