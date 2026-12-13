/**
 * The Repo's settings, in the `repokit` block of the root manifest: the scopes
 * packages are named under.
 */
import { Schema } from "effect";

/**
 * The root manifest's key the settings live under.
 *
 * @internal
 */
export const KEY = "repokit";

/**
 * An npm scope, `@` included, such as `@acme`.
 *
 * **When to use**
 *
 * Decode a scope a person typed with `Model.decodeScope`, which adds a missing
 * `@` first.
 *
 * @internal
 */
export const Scope = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^@[a-z0-9][a-z0-9._~-]*$/)),
  Schema.brand("Scope"),
);
/**
 * An npm scope, `@` included, such as `@acme`.
 *
 * @internal
 */
export type Scope = typeof Scope.Type;

/**
 * The private scope of a Repo whose settings name none.
 *
 * @internal
 */
export const DEFAULT_PRIVATE_SCOPE = Scope.make("@repo");

/**
 * The decoded settings block.
 *
 * **Details**
 *
 * A Struct, so unknown keys are dropped from this view and stay in the file. A
 * value of the wrong shape fails the manifest's decode.
 *
 * @internal
 */
export const Settings = Schema.Struct({
  /** The scope private packages are named under; `DEFAULT_PRIVATE_SCOPE` when unset. */
  privateScope: Schema.optional(Scope),
  /** The scope public packages publish under. */
  publicScope: Schema.optional(Scope),
});
/**
 * The decoded settings block.
 *
 * @internal
 */
export interface Settings extends Schema.Schema.Type<typeof Settings> {}

/**
 * One setting as it reads in the root manifest.
 *
 * **When to use**
 *
 * Use in a message that tells a person which setting to change.
 *
 * @internal
 */
export const asWritten = (key: keyof Settings, value?: string): string => {
  const shown = value === undefined ? `"${key}"` : `"${key}": ${JSON.stringify(value)}`;
  return `"${KEY}": { ${shown} }`;
};
