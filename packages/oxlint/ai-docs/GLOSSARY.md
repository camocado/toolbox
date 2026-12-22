# @camocado/oxlint

## Language

**Package**:
The nearest folder above a file with a `package.json`, so a package nested in another is its own.
_Avoid_: project, workspace

**Public package**:
A package without `"private": true`, which others can install, so what its `src/` imports must install with it, unless it is a CLI, whose bundle holds it.
_Avoid_: published package

**Private package**:
A package with `"private": true`, such as an app: nothing outside its Repo can install it.
_Avoid_: internal package, local package

**Library**:
A package whose `exports` open a module, which is anything besides `./package.json`: others import its modules. An entry that is `null` opens nothing.
_Avoid_: lib, module package

**CLI**:
A package with a `bin` whose `exports` hold only `./package.json`: it is run, never imported, so it exports none of its modules.
_Avoid_: tool, binary

**App**:
A package that is neither a Library nor a CLI: nothing imports its modules, so it has no public ones.
_Avoid_: application, service

**Public module**:
A file in a Library's or a CLI's `src/`, outside any `internal/` folder, that is no entry point, such as `src/Widget.ts`. Where it is decides that, not its name, though `unicorn/filename-case` has it named in PascalCase. In a Library, its exports are the API; a CLI's are for its own modules and tests, since it exports none.
_Avoid_: entry, export module

**Internal module**:
A file under an `internal/` folder in a package's `src/`, the root's or a source folder's, such as `src/repo/internal/json.ts`, named in camelCase. In a Library, its exports carry `@internal` and are stripped from the types it ships.
_Avoid_: private module, helper

**Source folder**:
A folder in a package's `src/` that groups some of its modules, such as `src/repo/`. The internal modules it owns are in its own `internal/`, `src/repo/internal/`, even when another source folder imports one.
_Avoid_: area, submodule

**Entry point**:
A package's `src/index.ts` or `src/bin.ts`, named for no module.
_Avoid_: barrel, main

**Type ID**:
A const named `TypeId` or `<Name>TypeId` whose string names the module it belongs to, and which marks what a value is.
_Avoid_: brand, tag

**Context key**:
The string a `Context.Service` or `Context.Reference` is looked up by, named for the module it serves.
_Avoid_: service ID, token

**Test**:
A file in a package's `test/` named `<module>.test.ts`, which Vitest runs.
_Avoid_: spec

**Helper**:
A file in a package's `test/utils/`, which tests import and Vitest doesn't run.
_Avoid_: test util, support file

**Fixture**:
Data a test reads, in a package's `test/fixtures/`.
_Avoid_: mock, sample
