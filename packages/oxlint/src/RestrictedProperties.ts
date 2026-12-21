/**
 * Entries for oxlint's `no-restricted-properties` rule, each its own, for a
 * config to spread into its own list. A rule's options in a later config
 * replace an earlier config's, so these are pieces to pick, not a config to
 * extend.
 *
 * **Example** (A config that bans what returns -1, and `JSON.parse`)
 *
 * ```ts
 * import * as RestrictedProperties from "@camocado/oxlint/RestrictedProperties"
 *
 * export default {
 *   rules: {
 *     "no-restricted-properties": [
 *       "error",
 *       ...RestrictedProperties.minusOneMethods,
 *       RestrictedProperties.jsonParse,
 *     ],
 *   },
 * }
 * ```
 *
 * @since 1.0.0
 */

/**
 * An entry of `no-restricted-properties`: a property, on any object or on
 * one, and what to use instead.
 *
 * @category models
 * @since 1.0.0
 */
export interface RestrictedProperty {
  /** The object it is banned on, or every object when left out. */
  readonly object?: string;
  /** The property, or every property of `object` when left out. */
  readonly property?: string;
  /** Objects it stays allowed on, when `object` is left out. Mutable, as oxlint's config type takes it. */
  readonly allowObjects?: Array<string>;
  /** What the report says to do instead. */
  readonly message: string;
}

/**
 * Effect's `withFallbackPrompt`, on `Flag`, `Argument` and `Param`, for a
 * CLI built on CliKit: a command asks for missing input from its handler,
 * through CliKit's `Ask`, which can ask what an earlier answer decides and use
 * the CLI's own services.
 *
 * @category constants
 * @since 1.0.0
 */
export const fallbackPrompt: RestrictedProperty = {
  property: "withFallbackPrompt",
  message: "Ask for missing input from the command's handler, through Ask in @camocado/clikit.",
};

/**
 * The methods that return -1 for nothing found, which no type makes the
 * caller handle, each pointing at Effect's counterpart, which returns an
 * `Option`. They stay allowed on Effect's `Array` and `String` modules.
 *
 * @category constants
 * @since 1.0.0
 */
export const minusOneMethods: ReadonlyArray<RestrictedProperty> = [
  { property: "findIndex", use: "Array.findFirstIndex" },
  { property: "findLastIndex", use: "Array.findLastIndex" },
  { property: "indexOf", use: "String.indexOf or Array.findFirstIndex" },
  { property: "lastIndexOf", use: "String.lastIndexOf or Array.findLastIndex" },
  { property: "search", use: "String.search" },
].map(({ property, use }) => ({
  property,
  allowObjects: ["Array", "String"],
  message: `It returns -1 for nothing found. Use Effect's ${use}, which returns an Option.`,
}));

/**
 * `JSON.parse`, which throws and returns `any`, pointing at Effect's
 * `Schema.fromJsonString`, which fails as an Effect. For code where what it
 * reads can be wrong; a test may want it, as one that throws fails the test.
 *
 * @category constants
 * @since 1.0.0
 */
export const jsonParse: RestrictedProperty = {
  object: "JSON",
  property: "parse",
  message:
    "It throws, and returns any. Decode with Schema.fromJsonString, which fails as an Effect.",
};
