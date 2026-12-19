/**
 * The schema behind `Draft.Committed`, apart from `Draft` so `HeldChanges` can
 * build one: `Draft` imports `HeldChanges`, which imports `Draft` for types alone.
 * Its fields are documented on `Draft.Committed`, whose declaration is the public one.
 */
import { Schema } from "effect";
import * as Change from "../Change.ts";

/** @internal */
export const Committed = Schema.Struct({
  dryRun: Schema.Boolean,
  changes: Schema.Array(Change.Change),
  runs: Schema.Array(Schema.String),
  userRuns: Schema.Array(Schema.String),
});
