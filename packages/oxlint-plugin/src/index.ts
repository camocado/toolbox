/**
 * The lint rules of `@camocado` Repos, as the oxlint plugin `camocado`.
 *
 * The rules keep packages apart: packages reach each other only by name, only
 * when declared, and a public package never through a private one. Two more
 * keep public modules public: a module's file name says whether it is public,
 * and a public one's exported declarations name no internal type. One has a
 * file import its own package's modules as namespaces. The rest hold Effect
 * code to the form Effect's own library modules use: tagged errors, type IDs
 * and context keys.
 *
 * @since 1.0.0
 */
import { definePlugin } from "vite-plus/lint/plugins";
import type { OxlintConfig } from "vite-plus/lint";
import * as EffectIds from "./internal/rules/effect-ids.ts";
import * as NamespaceImports from "./internal/rules/namespace-imports.ts";
import * as NoRelativePackageImports from "./internal/rules/no-relative-package-imports.ts";
import * as NoExtraneousDependencies from "./internal/rules/no-extraneous-dependencies.ts";
import * as NoInternalInPublicTypes from "./internal/rules/no-internal-in-public-types.ts";
import * as NoPrivateImports from "./internal/rules/no-private-imports.ts";
import * as TaggedErrors from "./internal/rules/tagged-errors.ts";
import * as TypeIdIdentity from "./internal/rules/type-id-identity.ts";

/** Files not named for a module: entry points and ambient declarations. */
const UNNAMED_FILES = ["^(index|bin)\\.tsx?$", "\\.d\\.ts$"];

/** Every rule, under its name. */
const rules = {
  "effect-ids": EffectIds.rule,
  "namespace-imports": NamespaceImports.rule,
  "no-extraneous-dependencies": NoExtraneousDependencies.rule,
  "no-internal-in-public-types": NoInternalInPublicTypes.rule,
  "no-private-imports": NoPrivateImports.rule,
  "no-relative-package-imports": NoRelativePackageImports.rule,
  "tagged-errors": TaggedErrors.rule,
  "type-id-identity": TypeIdIdentity.rule,
};

/**
 * The `camocado` plugin, with its rules under their names.
 *
 * **When to use**
 *
 * Use when a lint config loads the plugin itself. Most configs extend
 * `recommended` instead.
 *
 * @category utils
 * @since 1.0.0
 */
export default definePlugin({ meta: { name: "camocado" }, rules });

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
    // A file imports only packages its package.json lists, and a published package's src/
    // only those that install with it.
    "camocado/no-extraneous-dependencies": "error",
    // A public package's src/ imports no private package: consumers can't install it.
    "camocado/no-private-imports": "error",
    // A file that takes more than one export from a module of its own package imports it as
    // a namespace.
    "camocado/namespace-imports": "error",
    // A public module's exported declarations name no type from an internal module, whose
    // types the build strips from what ships.
    "camocado/no-internal-in-public-types": "error",
    // Errors, type IDs and context keys take the form Effect's own library modules give theirs.
    "camocado/tagged-errors": "error",
    "camocado/effect-ids": "error",
    "camocado/type-id-identity": "error",
    // Every rule, so one added above doesn't compile until it is turned on here.
  } satisfies Record<`camocado/${keyof typeof rules}`, "error">,
  // Public modules are PascalCase files, and internal ones kebab-case. Oxlint's own rule does
  // it, by folder: an app has no public modules, and the later override wins. The plugin is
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
        "unicorn/filename-case": ["error", { case: "kebabCase", ignore: UNNAMED_FILES }],
      },
    },
  ],
} satisfies OxlintConfig;
