# Fixing what the rules report

Each rule's message names a fix. Where there is more than one, this page says which to pick. A rule is turned off only for a reason that holds where it is turned off, written after `--`: `disable-reasons` fails a comment without one, and `reportUnusedDisableDirectives` fails one that silences nothing. Never turn a rule off to get past it.

## Packages

- **`no-relative-package-imports`**: import the other package by its name, through its `exports`. If the name doesn't resolve, add the package to this one's `package.json`, with `workspace:*` for one in the same Repo. If what you need isn't exported, export it from a public module there: don't import its file.
- **`no-extraneous-dependencies`**, unlisted: add the package to the `package.json` of the file's own package, not the Repo's root, which every package resolves through without listing it. In the field it ships in: `dependencies` or `peerDependencies` for what a public Library's `src/` imports, `devDependencies` for tests, config and a CLI's bundle.
- **`no-extraneous-dependencies`**, in `devDependencies` only: a public Library's `src/` imports it at runtime, so it must install with the Library. A package the consumer brings, such as `effect`, goes in `peerDependencies`; the rest in `dependencies`. When only its types are used, `import type` is the fix.
- **`no-private-imports`**: make the private package public when others should use it too; otherwise move the code into the public package. Listing it as a dependency doesn't help: it can't be installed.

## Modules

- **`namespace-imports`**: import the module as a namespace named for it, as `import * as Plan from "./plan.ts"`, and call through it. Don't split the file to get under two names.
- **`no-internal-in-public-types`**: the type is part of the API, so move it to a public module and export it there, with its doc comment and `@since`. Don't widen it to `unknown` or inline it to get past the rule.
- **`since-tags`**: `@since <major>.0.0`, the major version the export first ships in: the version about to be released for a new export. Once it ships, the tag never changes, even when the export does.
- **`effect-ids`**: in `src/Widget.ts` of `@acme/widget`, the type ID is `const TypeId = "~@acme/widget/Widget"`, and a context key `"@acme/widget/Widget"`, each with `/<Name>` after it for a second one in the module. In an internal module, `Widget` is the public module it serves, never its path under `internal/`.
- **`tagged-errors`**: the error's identifier is `` `${TypeId}/<Tag>` ``, its module's type ID with its tag, and its class body holds `readonly [TypeId] = TypeId`.
- **`type-id-identity`**: the property under a type ID holds the type ID itself, `typeof TypeId` in a type, or a variance struct of phantom type parameters: move any data to a property of its own.
- For all three, Effect's own `node_modules/effect/src/` is the reference the messages name, never an Effect example written for an application.

## File names

- **`unicorn/filename-case`**: a file is named for what it is. In a Library's `src/`, a public module is PascalCase and an internal module, under `internal/`, camelCase; `index.ts`, `bin.ts` and `.d.ts` files are named for no module. A test takes its module's name and case, a test of no one module is camelCase, and a helper in `test/utils/` is camelCase. An app's files and `test/fixtures/` are left alone. Renaming a public module renames what others import, so rename its imports with it; moving a file into or out of `internal/` decides whether it is public, so choose that first, then the name.

## Tests

- **`test-files`**: a file of tests is renamed `<module>.test.ts`, named for the module it tests; code that tests import moves to `test/utils/`; data moves to `test/fixtures/`. A test that never ran may fail once it runs: fix what it finds.
- **`no-internal-imports`**: test the Library through its public modules, and a CLI through its commands, as a caller does. Reach into `src/` only where the seam can't show a behaviour cheaply, such as a decoder's table of inputs, or a CLI, which exports no modules. Then the disable comment says which, for the whole file or the one import.
- **`disable-reasons`**: write why the rule doesn't hold here, after `--`. A reason that says only that the rule is in the way is no reason: fix the code instead.
