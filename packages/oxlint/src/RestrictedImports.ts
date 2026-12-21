/**
 * Patterns for oxlint's `no-restricted-imports` rule, each its own, for a
 * config to put in its own `patterns`. They hold a Repo's packages to the
 * `#src/*` import `rk` gives each one: a package's tests reach `src/` as
 * `#src/<path>`, and `src/` itself never does.
 *
 * **Example** (A config's tests, and its sources)
 *
 * ```ts
 * import * as RestrictedImports from "@camocado/oxlint/RestrictedImports"
 *
 * export default {
 *   overrides: [
 *     {
 *       files: ["**\/test/**\/*.ts"],
 *       rules: { "no-restricted-imports": ["error", { patterns: [RestrictedImports.relativeSrc] }] },
 *     },
 *     {
 *       files: ["**\/src/**\/*.ts"],
 *       rules: { "no-restricted-imports": ["error", { patterns: [RestrictedImports.srcImportInSrc] }] },
 *     },
 *   ],
 * }
 * ```
 *
 * @since 1.0.0
 */

/**
 * A pattern of `no-restricted-imports`: the specifiers it matches, and what
 * to import instead.
 *
 * @category models
 * @since 1.0.0
 */
export interface RestrictedImport {
  /** A regular expression the specifier matches. */
  readonly regex: string;
  /** What the report says to do instead. */
  readonly message: string;
}

/**
 * A relative import into a `src/` folder, for a package's tests: it reaches
 * past the package's `exports` map, which its name and public modules go
 * through, and past `#src/<path>`, which says it is an internal module.
 *
 * @category constants
 * @since 1.0.0
 */
export const relativeSrc: RestrictedImport = {
  regex: "^\\.{1,2}/(?:[^/]+/)*src(?:/|$)",
  message:
    "Import the package by its name and public modules, or an internal module as #src/<path>, not a relative path into src/.",
};

/**
 * `#src/<path>`, for a package's `src/`: it leads to `src/`'s TypeScript,
 * which the build in `dist/` never imports and Node won't run from
 * `node_modules`. A module in `src/` imports another by its relative path.
 *
 * @category constants
 * @since 1.0.0
 */
export const srcImportInSrc: RestrictedImport = {
  regex: "^#src/",
  message: "#src/ is for tests only: import a module in src/ by its relative path.",
};
