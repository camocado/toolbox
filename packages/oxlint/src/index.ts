/**
 * oxlint for `@camocado` Repos: the plugin `camocado` and the `recommended`
 * config that turns it on, and the pieces a config of its own is built from:
 * `Presets` and `RestrictedProperties`. Everything is
 * exported from here.
 *
 * The rules keep packages apart: packages reach each other only by name, only
 * when declared, and a public package never through a private one. A module's
 * folder decides whether it is public, and its file name shows it. One rule
 * has a file import its own package's modules as namespaces. Some keep tests
 * running and at their seam: every file in a `test/` folder is a test, a
 * helper or data, none imports an internal module unless it says why, and a
 * Library's import its public modules by name. Two give the rest of a
 * package's `src/` one path each way: `#src/` from tests, and a relative one
 * inside it. One has every comment that turns a rule off say why. One has every
 * export of a public Library carry the version it first shipped in. The rest
 * hold Effect code to the form Effect's own library modules use: tagged
 * errors, type IDs and context keys.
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
 * Entries for oxlint's `no-restricted-properties` rule, for a config's own
 * list.
 *
 * @since 1.0.0
 */
export * as RestrictedProperties from "./restricted-properties.ts";
