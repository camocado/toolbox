/**
 * The config a Repo extends to lint as `@camocado` Repos do: every rule of
 * the `camocado` plugin, and the names oxlint's own rules hold files to.
 *
 * @since 1.0.0
 */
import type { OxlintConfig } from "vite-plus/lint";
import type * as Plugin from "./plugin.ts";

/** Files not named for a module: entry points and ambient declarations. */
const UNNAMED_FILES = ["^(index|bin)\\.tsx?$", "\\.d\\.ts$"];

/**
 * An oxlint config that loads this package as the `camocado` plugin and turns
 * every rule on.
 *
 * **Example** (A Repo's lint config)
 *
 * ```ts
 * import type { OxlintConfig } from "vite-plus/lint"
 * import { recommended } from "@camocado/oxlint"
 *
 * export default { extends: [recommended] } satisfies OxlintConfig
 * ```
 *
 * @category configuration
 * @since 1.0.0
 */
export const recommended = {
  // Without this key, oxlint's extends turns its default plugins back on for a
  // Repo whose own config lists `plugins`. Empty adds none and removes none.
  plugins: [],
  jsPlugins: [{ name: "camocado", specifier: "@camocado/oxlint" }],
  rules: {
    // A relative import never leaves its package: packages reach each other by name.
    "camocado/no-relative-package-imports": "error",
    // A file imports only packages its package.json lists, and the src/ of a published
    // package that isn't a CLI only those that install with the package.
    "camocado/no-extraneous-dependencies": "error",
    // The src/ of a public package that isn't a CLI imports no private package: consumers
    // can't install it.
    "camocado/no-private-imports": "error",
    // A file that takes more than one export from a module of its own package imports it as
    // a namespace.
    "camocado/namespace-imports": "error",
    // Every export of a public module, and the module's header, carries @since and a version.
    "camocado/since-tags": "error",
    // Errors, type IDs and context keys take the form Effect's own library modules give theirs.
    "camocado/tagged-errors": "error",
    "camocado/effect-ids": "error",
    "camocado/type-id-identity": "error",
    // Every file in a package's test/ is a test or a helper, so none goes unrun, and no test is
    // in test/utils/.
    "camocado/test-files": "error",
    // No test is in a package's src/, which holds only what the package is built from.
    "camocado/no-tests-in-src": "error",
    // A test reaches its package through the seam a person or a caller uses, not an internal/
    // module, unless it says why in a comment on the import.
    "camocado/no-internal-imports": "error",
    // A test imports a Library's public modules by the package's name, so its exports hold
    // for its tests too.
    "camocado/library-imports-by-name": "error",
    // Any other module of its package's src/, a test imports as #src/<path>, and src/ itself
    // by a relative path.
    "camocado/no-relative-src-imports": "error",
    "camocado/no-subpath-imports-in-src": "error",
    // A comment that turns a rule off says why, after --, and no-internal-imports is turned
    // off one import at a time.
    "camocado/disable-reasons": "error",
    // Every rule, so one added above doesn't compile until it is turned on here.
  } satisfies Record<`camocado/${keyof typeof Plugin.rules}`, "error">,
  // A comment that turns off a rule with nothing to silence fails too, so none outlives its
  // reason. A Repo's own options add to these.
  options: { reportUnusedDisableDirectives: "error" },
  // Public modules are PascalCase files, internal ones camelCase, and tests and helpers named
  // to match. Oxlint's own rule does it, by folder: the later override wins. The plugin is
  // named here and not above, so it is added only where the rule needs it.
  overrides: [
    {
      files: ["**/src/**/*.{ts,tsx}"],
      plugins: ["unicorn"],
      rules: {
        "unicorn/filename-case": ["error", { case: "pascalCase", ignore: UNNAMED_FILES }],
      },
    },
    {
      files: ["apps/**/src/**/*.{ts,tsx}"],
      plugins: ["unicorn"],
      rules: { "unicorn/filename-case": "off" },
    },
    {
      files: ["**/src/**/internal/**/*.{ts,tsx}"],
      plugins: ["unicorn"],
      rules: {
        "unicorn/filename-case": ["error", { case: "camelCase", ignore: UNNAMED_FILES }],
      },
    },
    // A test takes its module's name and case, so either; one of no one module, such as a
    // test of a CLI's commands, is camelCase. A helper in test/utils/ is camelCase, as an
    // internal module is.
    {
      files: ["**/test/**/*.{ts,tsx}"],
      plugins: ["unicorn"],
      rules: {
        "unicorn/filename-case": [
          "error",
          { cases: { camelCase: true, pascalCase: true }, ignore: UNNAMED_FILES },
        ],
      },
    },
    {
      files: ["**/test/utils/**/*.{ts,tsx}"],
      plugins: ["unicorn"],
      rules: {
        "unicorn/filename-case": ["error", { case: "camelCase", ignore: UNNAMED_FILES }],
      },
    },
    // An app's modules, and so its tests, are named as it likes, and data a test reads is
    // named for what it fakes, modules in its src/ included.
    {
      files: ["apps/**/test/**/*.{ts,tsx}", "**/test/fixtures/**/*.{ts,tsx}"],
      plugins: ["unicorn"],
      rules: { "unicorn/filename-case": "off" },
    },
  ],
} satisfies OxlintConfig;
