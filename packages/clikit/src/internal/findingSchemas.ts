/**
 * The schemas behind `Findings.Fix` and `Findings.Finding`, apart from
 * `Findings` so `CliKitError` can list Findings in an error: `Findings` imports
 * `Draft`, which imports `CliKitError` by way of `CliKit`. `Findings` writes
 * their types out, so their field docs reach the published `.d.ts`.
 */
import * as Schema from "effect/Schema";

/** @internal */
export const Fix = Schema.TaggedUnion({
  Automatic: { lines: Schema.NonEmptyArray(Schema.String) },
  Manual: { advice: Schema.String },
  Unknown: {},
});

/** @internal */
export const Finding = Schema.Struct({
  location: Schema.String,
  problem: Schema.String,
  fix: Fix,
  check: Schema.optionalKey(Schema.String),
});
