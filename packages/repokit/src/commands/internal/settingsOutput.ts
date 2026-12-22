/**
 * How the commands that set the Repo's settings end: one commit, one Result
 * and one text, whichever command ran.
 */
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as Draft from "@camocado/clikit/Draft";
import * as Repo from "../../repo/Repo.ts";
import * as Settings from "../../repo/Settings.ts";
import * as SettingsFile from "../../repo/SettingsFile.ts";
import * as PlanOutput from "./planOutput.ts";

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
  return Result.make({ ...(yield* draft.commit), path, settings });
});

/**
 * What happened to the settings file, then every setting.
 *
 * @internal
 */
export const text = Effect.fnUntraced(function* (result: Result) {
  const show = yield* PlanOutput.show;
  const { privateScope, publicScope, tsCompiler, effectTsGo } = result.settings;
  const rows: ReadonlyArray<readonly [string, string]> = [
    ["privateScope", show.style.code(privateScope)],
    ["publicScope", show.style.code(publicScope)],
    ["tsCompiler", show.style.code(tsCompiler)],
    ["effectTsGo", show.style.code(String(effectTsGo))],
  ];
  const width = Math.max(...rows.map(([key]) => key.length));
  return [
    ...(yield* Draft.outputText(result)),
    // `init` may change the toolbox skill alone.
    ...(result.changes.some(({ path }) => path === result.path)
      ? []
      : [`${show.tag("unchanged", "info")} ${show.path(result.path)}`]),
    ...rows.map(([key, value]) => `    ${key.padEnd(width)} ${value}`),
  ];
});
