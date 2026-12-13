/**
 * How the commands that set the Repo's settings show them: one Result and one
 * text, whichever command wrote the file.
 */
import { Effect, Schema } from "effect";
import * as Draft from "@camocado/clikit/Draft";
import * as Settings from "../repo/Settings.ts";
import * as PlanOutput from "./plan-output.ts";

/** @internal */
export const SettingsResult = Schema.Struct({
  ...Draft.Committed.fields,
  /** The settings file, absolute. */
  path: Schema.String,
  /** Every setting, changed or not. */
  settings: Settings.Settings,
});
/** @internal */
export interface SettingsResult extends Schema.Schema.Type<typeof SettingsResult> {}

/**
 * What happened to the settings file, then every setting.
 *
 * @internal
 */
export const text = Effect.fnUntraced(function* (result: SettingsResult) {
  const show = yield* PlanOutput.show;
  const { privateScope, publicScope } = result.settings;
  return [
    ...(result.changes.length === 0
      ? [`${show.tag("Unchanged", "info")} ${show.path(result.path)}`]
      : yield* Draft.outputText(result)),
    `    privateScope ${show.style.code(privateScope)}`,
    `    publicScope  ${show.style.code(publicScope)}`,
  ];
});
