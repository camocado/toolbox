/**
 * How the commands that set the Repo's settings end: one commit, one Result
 * and one text, whichever command ran.
 */
import { Effect, Schema } from "effect";
import * as Draft from "@camocado/clikit/Draft";
import * as Model from "../repo/model.ts";
import * as Repo from "../repo/repo.ts";
import * as Settings from "../repo/settings.ts";
import * as SettingsFile from "../repo/settings-file.ts";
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
 * Writes `settings` to the Repo's settings file, or under a dry run only
 * reports it.
 *
 * @internal
 */
export const commit = Effect.fnUntraced(function* (settings: Settings.Settings) {
  const { root } = yield* Repo.Repo;
  const draft = yield* Draft.Draft;
  const path = yield* SettingsFile.hold(root, settings);
  return { ...(yield* draft.commit), path, settings } satisfies Result;
});

/**
 * What happened to the settings file, then every setting.
 *
 * @internal
 */
export const text = Effect.fnUntraced(function* (result: Result) {
  const show = yield* PlanOutput.show;
  const { privateScope, publicScope, workspaces, tsCompilerCommand, aiDocs } = result.settings;
  return [
    ...(result.changes.length === 0
      ? [`${show.tag("Unchanged", "info")} ${show.path(result.path)}`]
      : yield* Draft.outputText(result)),
    `    privateScope      ${show.style.code(privateScope)}`,
    `    publicScope       ${show.style.code(publicScope)}`,
    `    workspaces        ${show.style.code(workspaces.join(", "))}`,
    `    tsCompilerCommand ${show.style.code(Model.showCompilerCommand(tsCompilerCommand))}`,
    `    aiDocs            ${aiDocs.length === 0 ? "none" : show.style.code(Model.showAiDocs(aiDocs))}`,
  ];
});
