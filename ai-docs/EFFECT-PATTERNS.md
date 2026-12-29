# Effect patterns

Each pattern below is the `typescript-effect` skill's, beside the Effect file that shows it and this Repo's example. Read the Effect file in a row before writing that pattern, and copy this Repo's example.

The Effect rules that `vpr check` runs come from `@effect/tsgo`'s `correctness`, `antipattern`, `style` and `effectNative` presets, with a warning failing the check. `recommended` comes after them, which adds no rule but makes the ones it calls serious errors in an editor. The rules that are off, and why, are in `oxlint.config.ts`. Three are off as Effect's own repo has them: `unstable-api-usage` and `experimental-api-usage`, which its `tsconfig.base.json` turns off, and `schema-class-missing-brand`, which it leaves a suggestion its check never shows. This page overrides the `typescript` skill's rule that a single export is imported by name, for the packages `namespaceImportPackages` lists.

| Pattern | Effect | This Repo | Enforced by |
| --- | --- | --- | --- |
| A type ID: a `"~<package>/<Module>[/<Name>]"` const, unexported | `TypeId` in `cli/CliError.ts` and `Chunk.ts` | `TypeId` in `clikit/src/CliKitError.ts`, `AskedTypeId` in `clikit/src/Ask.ts` | `camocado/effect-ids` |
| An error: `` `${TypeId}/<Tag>` `` as its identifier, and `readonly [TypeId] = TypeId` | `UnrecognizedOption` in `cli/CliError.ts` | `MissingInput` in `clikit/src/CliKitError.ts` | `camocado/tagged-errors` |
| A type-ID property usually marks identity: `typeof TypeId`, or a variance struct. It may hold a module's own data, but never names an internal type in a public one | `Cause.ReasonProto` in `Cause.ts`, `Chunk` in `Chunk.ts`; data: `SnapshotTypeId` in `ui/Query.ts` | `Asked` in `clikit/src/Ask.ts` | `camocado/tagged-errors` for an error, `rk dts check` for an internal type |
| A guard checks for the type ID, for a module whose errors are exported as a union | `isCliError` in `cli/CliError.ts` | `isCliKitError` in `clikit/src/CliKitError.ts` | review |
| A context key: `"<package>/<Module>[/<Name>]"`, named for the public module it serves, even in `internal/` | `"effect/Clock"`, of `ClockRef` in `internal/effect.ts` | `"@camocado/clikit/Ask/CommandTree"`, `"@camocado/clikit/Spacing/Spacer"` in `internal/spacing.ts` | `camocado/effect-ids` |
| Another package's module: imported as a namespace from its own path, never from a barrel such as `effect`, `effect/cli` or `@camocado/clikit/repo` | `effect/src` imports its own modules relatively; its packages show it: `Layer` in `@effect/platform-node`'s `src/NodeServices.ts` | `Effect` in `repokit/src/commands/Rk.ts`, and `Function` in `clikit/src/Draft.ts` | the path: `no-restricted-imports`, which reports any import from a barrel; the namespace: `effecttsgo/prefer-namespace-import`, which reports a module taken by name. For the packages `namespaceImportPackages` lists in `tsconfig.base.json` |
| A public type names no internal one | [MODULES.md](./MODULES.md) | `Ask.Asked` | `rk dts check`, the release check |

## This Repo's choices

- **Unstable and experimental Effect APIs need no list.** Effect's repo turns those rules off, and so does this one. Every package uses one Effect version, the catalog's, so the tests meet a break in an unstable module before anything ships it. CliKit's `effect` peer range is one minor wide for the same reason.
- **Imports by path cover the whole Repo**, since one barrel import anywhere loads it all again. Both rules read the packages from `namespaceImportPackages` in `tsconfig.base.json`, which takes exact names, since a glob matches nothing, and leaves out `@effect/vitest`, whose exports are functions, not modules. A JSDoc example follows the same style, though only `rk jsdoc check` reads it. The exceptions are strings a test writes as a fixture to check a barrel itself, such as the release check's scripts that import the published root.
- **`<Module>` in a package that exports no modules**, such as repokit, is the module's own namespace, without its source folder: `RepoError` for `repo/RepoError.ts`. Two such modules of one name could then share a key, which nothing reports: the header of `effect-ids` says what to do.
- **Every error in `src/` takes this form**, a CLI's included. A test's errors are its own.
