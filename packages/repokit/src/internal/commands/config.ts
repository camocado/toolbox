/**
 * `config`, which changes the settings given by flag, and prints them all. It
 * never asks: `init` does.
 */
import { Effect, Option, Record } from "effect";
import { Command, Flag } from "effect/cli";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Output from "@camocado/clikit/Output";
import * as Model from "../repo/Model.ts";
import * as Repo from "../repo/Repo.ts";
import * as RepoError from "../repo/RepoError.ts";
import * as Settings from "../repo/Settings.ts";
import * as Options from "./options.ts";
import * as RepoSettings from "./settings.ts";
import * as SettingsOutput from "./settings-output.ts";

/** The setting given, if any. Decodes as `init` does, so a malformed one fails the same in both. */
const decodeGiven = <A, E>(
  given: Option.Option<string>,
  decode: (input: string) => Effect.Effect<A, E>,
) => Effect.transposeOption(Option.map(given, decode));

/** @internal */
export const config = Command.make(
  "config",
  {
    privateScope: Flag.String("private-scope").pipe(
      Flag.withMetavar("scope"),
      Flag.withDescription("Scope private packages are named under (kept when omitted)"),
      Flag.optional,
    ),
    publicScope: Flag.String("public-scope").pipe(
      Flag.withMetavar("scope"),
      Flag.withDescription("Scope public packages publish under (kept when omitted)"),
      Flag.optional,
    ),
    tsCompilerCommand: Flag.String("ts-compiler-command").pipe(
      Flag.withMetavar("command"),
      Flag.withDescription(
        "TypeScript compiler and its arguments, quoted as one and split on spaces (kept when omitted)",
      ),
      Flag.optional,
    ),
    dryRun: DryRun.flag,
  },
  (options) =>
    Effect.gen(function* () {
      const repo = yield* Repo.Repo;
      const draft = yield* Draft.Draft;
      const scopes = yield* Effect.all({
        privateScope: decodeGiven(options.privateScope, Model.decodeScope),
        publicScope: decodeGiven(options.publicScope, Model.decodeScope),
      });
      const compiler = yield* Effect.all({
        tsCompilerCommand: decodeGiven(options.tsCompilerCommand, Model.decodeCompilerCommand),
      });
      const settings = yield* RepoSettings.read({
        ...Record.getSomes(scopes),
        ...Record.getSomes(compiler),
      });
      const path = yield* repo.holdSettings(settings);
      return {
        ...(yield* draft.commit),
        path,
        settings,
      } satisfies SettingsOutput.Result;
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
      args: '--ts-compiler-command "effect-tsgo tsrs"',
      description: "Change the compiler jsdoc typecheck runs, its arguments in the same quotes",
    },
    {
      args: "--public-scope @acme --dry-run",
      description: "Show what would be written, and write nothing",
    },
  ]),
);
