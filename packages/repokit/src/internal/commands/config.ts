/**
 * `config`, which changes the settings given by flag, and prints them all. It
 * never asks: `init` does.
 */
import { Effect, Option, Record } from "effect";
import { Command } from "effect/cli";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Output from "@camocado/clikit/Output";
import * as Model from "../repo/model.ts";
import * as RepoError from "../repo/repo-error.ts";
import * as Settings from "../repo/settings.ts";
import * as Options from "./options.ts";
import * as SettingFlags from "./setting-flags.ts";
import * as RepoSettings from "./settings.ts";
import * as SettingsOutput from "./settings-output.ts";
import * as ManagedPatterns from "./managed-patterns.ts";

/** The setting given, if any. Decodes as `init` does, so a malformed one fails the same in both. */
const decodeGiven = <A, E>(
  given: Option.Option<string>,
  decode: (input: string) => Effect.Effect<A, E>,
) => Effect.transposeOption(Option.map(given, decode));

/** @internal */
export const config = Command.make(
  "config",
  {
    ...SettingFlags.make("kept when omitted"),
    dryRun: DryRun.flag,
  },
  (options) =>
    Effect.gen(function* () {
      const scopes = yield* Effect.all({
        privateScope: decodeGiven(options.privateScope, Model.decodeScope),
        publicScope: decodeGiven(options.publicScope, Model.decodeScope),
      });
      const patterns = yield* Effect.all({
        workspaces: ManagedPatterns.decodeGiven(options.workspaces),
      });
      const compiler = yield* Effect.all({
        tsCompilerCommand: decodeGiven(options.tsCompilerCommand, Model.decodeCompilerCommand),
      });
      const docs = yield* Effect.all({
        aiDocs: decodeGiven(options.aiDocs, Model.decodeAiDocs),
      });
      const settings = yield* RepoSettings.read({
        ...Record.getSomes(scopes),
        ...Record.getSomes(patterns),
        ...Record.getSomes(compiler),
        ...Record.getSomes(docs),
      });
      return yield* SettingsOutput.commit(settings);
    }).pipe(
      RepoError.draftFailed,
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
      args: '--workspaces "libs/*" --workspaces "tools/*"',
      description: "Change which Workspace patterns rk manages: those given replace the rest",
    },
    {
      args: '--ts-compiler-command "effect-tsgo tsrs"',
      description: "Change the compiler jsdoc typecheck runs, its arguments in the same quotes",
    },
    {
      args: "--public-scope @acme --dry-run",
      description: "Show what would be written, and write nothing",
    },
  ]),
);
