/**
 * The schema behind `Draft.Committed`, apart from `Draft` so `HeldChanges` can
 * build one: `Draft` imports `HeldChanges`, which imports `Draft` for types alone.
 * `Draft.Committed` writes its type out, so its field docs reach the published `.d.ts`.
 */
import * as Schema from "effect/Schema";
import * as Change from "../Change.ts";

/** @internal */
export const Committed = Schema.Struct({
  dryRun: Schema.Boolean,
  changes: Schema.Array(Change.Change),
  runs: Schema.Array(Schema.String),
  userRuns: Schema.Array(Schema.String),
});
