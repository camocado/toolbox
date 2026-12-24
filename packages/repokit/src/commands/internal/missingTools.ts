/**
 * The compiler tools a check needs, looked for before it runs them.
 */
import * as Effect from "effect/Effect";
import * as Ask from "@camocado/clikit/Ask";
import * as Findings from "@camocado/clikit/Findings";
import * as PackageManager from "@camocado/clikit/repo/PackageManager";
import * as Members from "../../repo/Members.ts";
import * as RepoError from "../../repo/RepoError.ts";
import * as Settings from "../../repo/Settings.ts";
import * as SettingsFile from "../../repo/SettingsFile.ts";
import * as TsCompiler from "../../repo/TsCompiler.ts";

/**
 * Reports each of `tools` the Repo hasn't installed, naming the setting that
 * asks for it, and gives whether there was any.
 *
 * @internal
 */
export const report = Effect.fnUntraced(function* (tools: ReadonlyArray<TsCompiler.Tool>) {
  const { root } = yield* Members.Members;
  const findings = yield* Findings.Findings;
  const packageManager = yield* PackageManager.PackageManager;
  const settings = yield* Settings.Current;
  const missing = yield* Effect.filter(tools, ({ bin }) =>
    Effect.map(packageManager.isInstalled(bin), (installed) => !installed),
  ).pipe(RepoError.draftFailed);
  if (missing.length === 0) return false;
  const cli = yield* Ask.CommandTree;
  const location = yield* SettingsFile.pathIn(root);
  yield* Effect.forEach(
    missing,
    (tool) =>
      findings.report({
        location,
        problem: `"${tool.setting}": ${JSON.stringify(settings[tool.setting])} runs ${tool.bin}, which isn't in node_modules/.bin`,
        fix: Findings.manual(TsCompiler.fix({ cli: cli.name, tool })),
      }),
    { concurrency: 1, discard: true },
  );
  return true;
});
