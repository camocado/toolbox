/**
 * oxlint for `@camocado` Repos: the plugin `camocado` and the `recommended`
 * config that turns it on, and the pieces a config of its own is built from:
 * `Presets`, `RestrictedImports` and `RestrictedProperties`. Everything is
 * exported from here.
 *
 * The rules keep packages apart: packages reach each other only by name, only
 * when declared, and a public package never through a private one. Two more
 * keep public modules public: where a module is decides whether it is public,
 * and its file name shows it, and a public one's exported declarations name no
 * internal type. One has a file import its own package's modules as
 * namespaces. Two keep tests running and at their seam: every file in a
 * `test/` folder is a test, a helper or data, and none imports its package's
 * internal modules unless it says why. One has every comment that turns a rule
 * off say why. One has every export of a public Library carry the version it
 * first shipped in. The rest hold Effect code to the form Effect's own library
 * modules use: tagged errors, type IDs and context keys.
 *
 * @since 1.0.0
 */

/**
 * The `camocado` plugin: this package's lint rules, under their names.
 *
 * @since 1.0.0
 */
export { default } from "./plugin.ts";

/**
 * The config a Repo extends: every rule of the plugin, and the names oxlint's
 * own rules hold files to.
 *
 * @since 1.0.0
 */
export { recommended } from "./recommended.ts";

/**
 * Helpers for the presets an oxlint config extends, such as `@effect/tsgo`'s.
 *
 * @since 1.0.0
 */
export * as Presets from "./presets.ts";

/**
 * Patterns for oxlint's `no-restricted-imports` rule, for a config's own
 * `patterns`.
 *
 * @since 1.0.0
 */
export * as RestrictedImports from "./restricted-imports.ts";

/**
 * Entries for oxlint's `no-restricted-properties` rule, for a config's own
 * list.
 *
 * @since 1.0.0
 */
export * as RestrictedProperties from "./restricted-properties.ts";
