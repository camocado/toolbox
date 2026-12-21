/**
 * Helpers for the presets an oxlint config extends: shared configs, such as
 * `@effect/tsgo`'s, that each turn a set of rules on.
 *
 * @since 1.0.0
 */

/**
 * What `allOff` reads of a preset: the rules it sets.
 *
 * @category models
 * @since 1.0.0
 */
export interface Preset {
  /** Each rule the preset sets, by name, to whatever it sets it to. */
  readonly rules?: Readonly<Record<string, unknown>> | undefined;
}

/**
 * Every rule the presets set, turned off: for an override covering files the
 * presets don't suit, such as files that don't use the library they are for.
 *
 * **Example** (A config's files that don't use Effect)
 *
 * ```ts
 * import * as Presets from "@camocado/oxlint/Presets"
 *
 * const style = { rules: { "effect/prefer-pipe": "warn" } }
 *
 * export default {
 *   extends: [style],
 *   overrides: [{ files: ["**\/*.mjs"], rules: Presets.allOff([style]) }],
 * }
 * // Presets.allOff([style]) => { "effect/prefer-pipe": "off" }
 * ```
 *
 * @category utils
 * @since 1.0.0
 */
export const allOff = (presets: ReadonlyArray<Preset>): Record<string, "off"> =>
  Object.fromEntries(
    presets.flatMap(({ rules }) => Object.keys(rules ?? {})).map((rule) => [rule, "off"]),
  );
