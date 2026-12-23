# Modules

## Public and internal modules

A public module is something a caller names and uses: in a Library, a file consumers import by
name. Every file outside an `internal/` folder is one. An internal module is how public modules do
their work, kept under `src/internal/` or a source folder's `src/<folder>/internal/`, and out of the
package's exports. Which one a file is follows [Deciding where code goes](#deciding-where-code-goes).
Testing is never the reason to make a module public: a test that needs an internal one can import
it (see [Import paths](#import-paths)).

An export that must stay in a public module without being API, such as one whose move to
`internal/` would create an import cycle, carries `@internal`. A build config with
`stripInternal` leaves it out of the published `.d.ts`. A public declaration whose type names an
`@internal` one then breaks the published types, which means the named one is API after all.

## File names

A module's file name says whether it is public: PascalCase in `src/`, named for its namespace (`src/Draft.ts`, imported as `Draft`), and camelCase anywhere under `internal/`, as Effect's internal modules are, even when it holds a service or is imported as a namespace (`src/repo/internal/pnpmPackages.ts`, imported as `PnpmPackages`). A folder under `internal/` is camelCase too. Entry points, `index.ts` and `bin.ts`, stay lowercase. A CLI's own modules are public modules too, PascalCase at the top of `src/` or of a source folder, though it exports none of them. A module that moves into or out of `internal/` is renamed to match, and so is its test.

## Deciding where code goes

Ask in order. The first yes decides.

1. **Does a public declaration's type name it?** Public: hiding it would break the published types.
2. **Would two public modules import each other to use it?** Internal, so both import it instead of each other. Effect keeps its runtime core in `internal/`, so `Effect`, `Exit` and `Cause` never import one another.
3. **Is it a helper several modules share, with no meaning of its own to a caller?** Internal. Effect's glob matcher sits behind `FileSystem`, `Glob` and `PathFilter`. Being shared isn't enough: `PathFilter` is shared too, and public, because callers build one and pass it in.
4. **Is it how one module works rather than what it offers**, something you could rewrite without any caller noticing, such as a parser, a codec, or the implementation a run picks? Internal, beside that module. Effect's `Base64` keeps its codec in `internal/base64.ts`.
5. **Otherwise** callers name it and use it: public.

**Which `internal/`:** the one in the source folder that owns the module, such as `src/repo/internal/`, even when another source folder imports it, as Effect's `http-api` imports from `http/internal/`. `src/internal/` is for what no one source folder owns. The package's `exports` block every one.

**When unsure:** a Library picks internal. Making an internal module public later is a minor release, and the reverse breaks consumers. A CLI or an app publishes no modules, so it has no such bias: go by the answers.

A service whose implementation is picked per run splits three ways: the public module holds the service and what callers use, an internal module builds the implementation for the run, and the public module that wires the run calls it. Effect's `cli` does this with `CliOutput.Formatter`, `internal/formatter.ts` and `Command.run`.

**An extension API**, such as one for plugins, is a deliberate set of modules designed for it, never the internals that happen to exist.

**Another package needs an internal.** The other package is a consumer, so in order of preference:

- Make it public, in a module of its own when it is an extension point. Test support, such as fakes and fixtures, goes in a public testing module the other package lists in `devDependencies`.
- When the two packages' code shares internals throughout, they are one package: merge them, each part in a `src/<dir>/` with its own `internal/`, as Effect's `http`, `rpc` and `cli` live in `effect`.
- When several packages share code none of them owns, it is a package of its own.
- A few lines: copy them.

A path alias, a relative import into another package's `src/`, or an `exports` entry opened for one package is never the answer.

## Imports

Import every module as a namespace, public or internal, including inside its own package and
in tests. Use `import type * as` when only its types are used. The one exception is a module
you take a single export from, which is imported by name.

```ts
import * as Plan from "./Plan.ts";
import type * as Model from "./Model.ts";
import * as Manifest from "./internal/manifest.ts";
import { decodeText } from "./internal/text.ts"; // the only export used from this module

const plan = yield* Plan.create(snapshot, template, name, "private");
```

### Import paths

| Importing | Written as |
| --- | --- |
| Another module of the package, from `src/` | A relative path, `./Plan.ts` |
| A Library's public module, from its tests | The package's name, `@repo/pkg/Plan`, as a consumer does, so the `exports` map holds for tests too |
| Any other module of the package, from its tests | `#src/<path>`: `#src/internal/json`, or a CLI's `#src/Plan`, since a CLI exports no modules |

`#src/*` is an entry in the package's `imports`: see [`TSCONFIG.md`](./TSCONFIG.md).

**A test imports an internal module only with a reason.** Test through the public modules, or a CLI's commands, so a test breaks only when something a caller sees does. Import the internal module when all of these hold: it has a contract of its own, such as a parser's or a path helper's; its cases are many, and slow or impractical to reach through the public API; and no test there covers them already. A comment on each such import says which contract, and why the public API can't reach its cases.

## Export names

Name each export for its namespaced call site: `Plan.create`, not `Plan.planCreate`. A service
tag named after its module is the exception, and reads `Workspace.Workspace`.

## Tree-shaking

Namespace imports tree-shake like named imports while the namespace is only used through
member access. Passing it as a value, spreading it, or indexing it with a computed key keeps
the whole module.
