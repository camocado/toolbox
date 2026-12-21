/**
 * oxlint for `@camocado` Repos: the plugin `camocado` and the `recommended`
 * config that turns it on, and the pieces a config of its own is built from:
 * `Presets`, `RestrictedImports` and `RestrictedProperties`. Everything is
 * exported from here.
 *
 * The rules keep packages apart: packages reach each other only by name, only
 * when declared, and a public package never through a private one. Two more
 * keep public modules public: a module's file name says whether it is public,
 * and a public one's exported declarations name no internal type. One has a
 * file import its own package's modules as namespaces. Two keep tests
 * running and at their seam: every file in a `test/` folder is a test, a
 * helper or data, and none imports its package's internal modules unless it
 * says why. One has every comment that turns a rule off say why. The rest hold
 * Effect code to the form Effect's own library modules use: tagged errors, type IDs
 * and context keys.
 *
 * @since 1.0.0
 */
export { default } from "./plugin.ts";
export { recommended } from "./recommended.ts";
export * as Presets from "./presets.ts";
export * as RestrictedImports from "./restricted-imports.ts";
export * as RestrictedProperties from "./restricted-properties.ts";
