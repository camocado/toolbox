/**
 * How the commands that set the Repo's settings show them: one Result and one
 * text, whichever command ran.
 */
import { Effect, Schema } from "effect";
import * as Draft from "@camocado/clikit/Draft";
import * as Model from "../repo/Model.ts";
import * as Settings from "../repo/Settings.ts";
import * as PlanOutput from "./plan-output.ts";

/** @internal */
export const Result = Schema.Struct({
  ...Draft.Committed.fields,
  /** The settings file, absolute. */
  path: Schema.String,
  /** Every setting, changed or not. */
  settings: Settings.Settings,
});
/** @internal */
export interface Result extends Schema.Schema.Type<typeof Result> {}

/**
 * What happened to the settings file, then every setting.
 *
 * @internal
 */
export const text = Effect.fnUntraced(function* (result: Result) {
  const show = yield* PlanOutput.show;
  const { privateScope, publicScope, tsCompilerCommand } = result.settings;
  return [
    ...(result.changes.length === 0
      ? [`${show.tag("Unchanged", "info")} ${show.path(result.path)}`]
      : yield* Draft.outputText(result)),
    `    privateScope      ${show.style.code(privateScope)}`,
    `    publicScope       ${show.style.code(publicScope)}`,
    `    tsCompilerCommand ${show.style.code(Model.showCompilerCommand(tsCompilerCommand))}`,
  ];
});
