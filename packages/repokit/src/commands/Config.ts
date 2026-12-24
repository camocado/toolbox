/**
 * `config`, which changes the settings given by flag, and prints them all. It
 * never asks: `init` does.
 */
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Record from "effect/Record";
import * as Command from "effect/cli/Command";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Output from "@camocado/clikit/Output";
import * as Model from "../repo/Model.ts";
import * as RepoError from "../repo/RepoError.ts";
import * as Settings from "../repo/Settings.ts";
import * as Options from "./internal/options.ts";
import * as SettingFlags from "./internal/settingFlags.ts";
import * as RepoSettings from "./internal/settings.ts";
import * as SettingsOutput from "./internal/settingsOutput.ts";

/** The setting given, if any. Decodes as `init` does, so a malformed one fails the same in both. */
const decodeGiven = <A, E>(
  given: Option.Option<string>,
  decode: (input: string) => Effect.Effect<A, E>,
) => given.pipe(Option.map(decode), Effect.transposeOption);

/** The `config` command. */
export const config = Command.make(
  "config",
  {
    ...SettingFlags.make("kept when omitted"),
    ...SettingFlags.compiler,
    dryRun: DryRun.flag,
  },
  (options) =>
    Effect.gen(function* () {
      const scopes = yield* Effect.all(
        {
          privateScope: decodeGiven(options.privateScope, Model.decodeScope),
          publicScope: decodeGiven(options.publicScope, Model.decodeScope),
        },
        { concurrency: 1 },
      );
      const settings = yield* RepoSettings.read({
        ...Record.getSomes(scopes),
        ...Record.getSomes({ tsCompiler: options.tsCompiler }),
        ...Record.getSomes({ effectTsGo: options.effectTsGo }),
      });
      return yield* SettingsOutput.commit(settings);
    }).pipe(
      RepoError.fromPlatformError,
      Output.command({ result: SettingsOutput.Result, text: SettingsOutput.text }),
    ),
).pipe(
  DryRun.provide,
  Command.withDescription(
    `Change this repo's settings in ${Settings.FILE} by flag, or print them when given none`,
  ),
  Options.examples([
    { args: "", description: "Print every setting" },
    { args: "--public-scope @acme", description: "Change one setting, and keep the rest" },
    {
      args: "--ts-compiler tsc --no-effect-tsgo",
      description: "Change the compiler checks run, and run it without effect-tsgo",
    },
    {
      args: "--public-scope @acme --dry-run",
      description: "Show what would be written, and write nothing",
    },
  ]),
);
