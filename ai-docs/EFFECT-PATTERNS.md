# Effect patterns

Effect code here follows Effect's own library source: `node_modules/effect/src` in any package that depends on `effect`. Effect's `AGENTS.md` and `ai-docs/` examples are application code, and its library modules differ from them, for example in error identifiers. Read the Effect file in a row before writing that pattern, and copy this Repo's example.

Where Effect's source and its language service disagree, the language service wins, since `vpr check` runs it. This page overrides the `typescript-effect` skill where the two disagree.

| Pattern | Effect | This Repo | Enforced by |
| --- | --- | --- | --- |
| A type ID: a `"~<package>/<Module>[/<Name>]"` const, unexported | `cli/CliError.ts:25`, `Chunk.ts:35` | `clikit/src/CliKitError.ts:21`, `AskedTypeId` in `clikit/src/Ask.ts` | `camocado/effect-ids` |
| An error: `` `${TypeId}/<Tag>` `` as its identifier, and `readonly [TypeId] = TypeId` | `cli/CliError.ts:204`, `:216` | `MissingInput` in `clikit/src/CliKitError.ts:91` | `camocado/tagged-errors` |
| A brand on data classes only: `Schema.Class<User, { readonly brand: unique symbol }>` | The language service's `schemaClassMissingBrand` | none yet | `effecttsgo/schema-class-missing-brand` |
| A type-ID property marks identity: `typeof TypeId`, or a variance struct, never data | `Cause.ts:275`, `Chunk.ts:55` | `Asked` in `clikit/src/Ask.ts:64` | `camocado/type-id-identity` |
| A guard checks for the type ID, for a module whose errors are exported as a union | `isCliError`, `cli/CliError.ts:48` | `isCliKitError`, `clikit/src/CliKitError.ts:59` | review |
| A context key: `"<package>/<Module>[/<Name>]"`, named for the public module it serves, even in `internal/` | `"effect/Clock"`, `internal/effect.ts:6509` | `"@camocado/clikit/Ask/CommandTree"`, `"@camocado/clikit/Spacing/Spacer"` in `internal/spacing.ts` | `camocado/effect-ids` |
| A public type names no internal one | [MODULES.md](./MODULES.md) | `Ask.Asked` | `camocado/no-internal-in-public-types`, the release check |

## Why

- **Errors take no brand.** The type ID does the brand's job with a property that exists at runtime. A plain object can't pass for an error, whose type holds `YieldableError`'s members. Two errors with one tag and the same fields, such as clikit-repo's and repokit's `UnknownPackage`, are told apart by their modules' type IDs. A brand would add a `.brand` to the type that no instance has. `tsconfig.effect.json` sets `brandedSchemaClasses` to `Class`, `TaggedClass` and `Opaque`, so the language service still asks a data class for a brand: a plain `{ name: "Alice" }` passes for an unbranded `User`.
- **`<Module>` in a type ID or key.** In a public module, it's that module's path under `src/`, such as `cli/Prompt`. In an internal module, it's a public module the key serves. In a package with no public modules, such as repokit, it's the internal module's own namespace, such as `RepoError` for `internal/repo/repo-error.ts`.
- **Every error in `src/` takes this form**, a CLI's included. A test's errors are its own.
