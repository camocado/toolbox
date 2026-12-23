# @camocado/oxlint

oxlint rules for a Repo of TypeScript packages on Effect, as the `camocado` plugin. They keep packages apart, name files by whether their module is public, keep tests running, and hold Effect code to the form Effect's own modules use.

## Installing it

It runs in oxlint through Vite+, so install it beside `vite-plus`:

```sh
pnpm add -D @camocado/oxlint vite-plus
```

## Turning it on

Extend `recommended` in your lint config. It loads the plugin, turns on every rule, and names files by whether a module is public:

```ts
// oxlint.config.ts
import { recommended } from "@camocado/oxlint";
import type { OxlintConfig } from "vite-plus/lint";

export default { extends: [recommended] } satisfies OxlintConfig;
```

Then import it as the `lint` block of `vite.config.ts`, and run `vp lint`:

```ts
// vite.config.ts
import { defineConfig } from "vite-plus";
import lint from "./oxlint.config.ts";

export default defineConfig({ lint });
```

A config of your own can also take the pieces this Repo's is built from: `Presets.allOff` and `RestrictedProperties`. See [this Repo's `oxlint.config.ts`](https://github.com/camocado/toolbox/blob/main/oxlint.config.ts).

## The rules

The rules and their messages use these terms:

- A **Library** is a package whose `exports` open a module, which is anything besides `./package.json`. Others import it.
- A **CLI** is a package with a `bin` whose `exports` hold only `./package.json`. It is run, never imported, and a public one ships as one bundle with its dependencies inside.
- An **internal module** is a file under an `internal/` folder in a package's `src/`, such as `src/internal/json.ts` or `src/repo/internal/json.ts`.
- A **public module** is any other file in a Library's or a CLI's `src/`, except `.d.ts` files, tests and its entry points, `index.ts` and `bin.ts`.

| Rule | Catches |
| --- | --- |
| `no-relative-package-imports` | A relative import that leaves its package, rather than reaching the other package by name |
| `no-extraneous-dependencies` | An import of a package the file's `package.json` doesn't list (for types alone, listing its `@types/` package is enough), or, in the `src/` of a public package that isn't a CLI, a package that doesn't install with it |
| `no-private-imports` | The `src/` of a public package that isn't a CLI importing a private package, which nobody can install |
| `namespace-imports` | A file taking more than one export from a module of its own package by name, rather than as a namespace |
| `since-tags` | An export of a public Library's public module, or the module's header, without `@since` |
| `tagged-errors` | A `Schema.TaggedError` not in the form Effect's own modules give theirs |
| `effect-ids` | A type ID or context key not named for its module, as Effect's are |
| `type-id-identity` | Data under a type ID, which only marks what a value is |
| `test-files` | A file in `test/` that is neither a test nor in `test/utils/` or `test/fixtures/`, so Vitest never runs it, or a test in `test/utils/`. Declaration files may be anywhere. Vitest does run a test in `test/fixtures/`, so exclude `**/test/fixtures/**` in its config when a fake package there has its own |
| `no-tests-in-src` | A test in a package's `src/`, rather than in its `test/` |
| `no-internal-imports` | A test importing an `internal/` module without a comment on the import that says why |
| `library-imports-by-name` | A Library's test importing one of its public modules from `src/`, rather than by the package's name |
| `no-relative-src-imports` | A test importing its package's `src/` by a relative path, other than a Library's public modules,, rather than as `#src/<path>` |
| `no-subpath-imports-in-src` | A module in `src/` importing another as `#src/<path>`, rather than by its relative path |
| `disable-reasons` | A comment that turns a rule off without saying why after `--`, or turns `no-internal-imports` off for a whole file |

Each rule's message says how to fix what it reports.

`disable-reasons` can't report a comment that turns it off too, such as `/* oxlint-disable */`, with or without a reason: the comment silences the report. `rk lint check`, from `@camocado/repokit`, reports those.

`no-relative-src-imports` and `no-subpath-imports-in-src` rely on each package having `"imports": { "#src/*": "./src/*.ts" }` in its `package.json`. A Repo without that entry turns both off in its own `rules`, and the others still hold:

```ts
export default {
  extends: [recommended],
  rules: {
    "camocado/no-relative-src-imports": "off",
    "camocado/no-subpath-imports-in-src": "off",
  },
} satisfies OxlintConfig;
```

## License

MIT
