# Effect patterns

Effect code here follows Effect's own library source: `node_modules/effect/src` in any package that depends on `effect`. Effect's `AGENTS.md` and `ai-docs/` examples are application code, and its library modules differ from them, for example in error identifiers. Read the Effect file in a row before writing that pattern, and copy this Repo's example.

The Effect rules that `vpr check` runs come from `@effect/tsgo`'s `correctness`, `antipattern`, `style` and `effectNative` presets, with a warning failing the check. `recommended` comes after them, which adds no rule but makes the ones it calls serious errors in an editor. The rules that are off, and why, are in `oxlint.config.ts`. Three are off as Effect's own repo has them: `unstable-api-usage` and `experimental-api-usage`, which its `tsconfig.base.json` turns off, and `schema-class-missing-brand`, which it leaves a suggestion its check never shows. This page overrides the `typescript-effect` skill where the two disagree.

| Pattern | Effect | This Repo | Enforced by |
| --- | --- | --- | --- |
| A type ID: a `"~<package>/<Module>[/<Name>]"` const, unexported | `cli/CliError.ts:25`, `Chunk.ts:35` | `clikit/src/CliKitError.ts:21`, `AskedTypeId` in `clikit/src/Ask.ts` | `camocado/effect-ids` |
| An error: `` `${TypeId}/<Tag>` `` as its identifier, and `readonly [TypeId] = TypeId` | `cli/CliError.ts:204`, `:216` | `MissingInput` in `clikit/src/CliKitError.ts:91` | `camocado/tagged-errors` |
| A type-ID property marks identity: `typeof TypeId`, or a variance struct, never data | `Cause.ts:275`, `Chunk.ts:55` | `Asked` in `clikit/src/Ask.ts:64` | `camocado/type-id-identity` |
| A guard checks for the type ID, for a module whose errors are exported as a union | `isCliError`, `cli/CliError.ts:48` | `isCliKitError`, `clikit/src/CliKitError.ts:59` | review |
| A context key: `"<package>/<Module>[/<Name>]"`, named for the public module it serves, even in `internal/` | `"effect/Clock"`, `internal/effect.ts:6509` | `"@camocado/clikit/Ask/CommandTree"`, `"@camocado/clikit/Spacing/Spacer"` in `internal/spacing.ts` | `camocado/effect-ids` |
| A public type names no internal one | [MODULES.md](./MODULES.md) | `Ask.Asked` | `camocado/no-internal-in-public-types`, the release check |

## Why

- **No brand type argument**, on errors or data classes, as in Effect's source. The language service suggests `{ readonly brand: unique symbol }`, and Effect's own repo leaves that a suggestion its check never shows. For an error, the type ID does the brand's job with a property that exists at runtime: a plain object can't pass for an error, whose type holds `YieldableError`'s members, and two errors with one tag and the same fields, such as an `UnknownPackage` in each of two packages, are told apart by their modules' type IDs. A data class has no such member, so a plain `{ name: "Alice" }` passes for a `User`: construct one with its `.make` or decode it, never write it as a literal.
- **Unstable and experimental Effect APIs need no list.** Effect's repo turns those rules off, and so does this one. Every package uses one Effect version, the catalog's, so the tests meet a break in an unstable module before anything ships it. CliKit's `effect` peer range is one minor wide for the same reason.
- **`<Module>` in a type ID or key.** In a public module, it's that module's path under `src/`, such as `cli/Prompt`. In an internal module, it's a public module the key serves. In a package with no public modules, such as repokit, it's the internal module's own namespace, such as `RepoError` for `internal/repo/repo-error.ts`.
- **Every error in `src/` takes this form**, a CLI's included. A test's errors are its own.
