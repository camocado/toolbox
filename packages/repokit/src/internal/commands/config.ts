/**
 * `config`, which changes the settings given by flag, and prints them all. It
 * never asks: `init` does.
 */
import { Effect, Option } from "effect";
import { Command, Flag } from "effect/cli";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Output from "@camocado/clikit/Output";
import * as Model from "../repo/Model.ts";
import * as Repo from "../repo/Repo.ts";
import * as RepoError from "../repo/RepoError.ts";
import * as Settings from "../repo/Settings.ts";
import * as SettingsFile from "../repo/settings-file.ts";
import * as Options from "./options.ts";
import * as SettingsOutput from "./settings-output.ts";

/** The scope given, decoded as `init` decodes it, or else the current one. */
const scopeOr = (given: Option.Option<string>, current: Settings.Scope) =>
  Option.match(given, {
    onNone: () => Effect.succeed(current),
    onSome: Model.decodeScope,
  });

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
    dryRun: DryRun.flag,
  },
  (options) =>
    Effect.gen(function* () {
      const { root } = yield* Repo.Repo;
      const draft = yield* Draft.Draft;
      const current = yield* Settings.Current;
      const settings: Settings.Settings = yield* Effect.all({
        privateScope: scopeOr(options.privateScope, current.privateScope),
        publicScope: scopeOr(options.publicScope, current.publicScope),
      });
      const path = yield* SettingsFile.hold(root, settings);
      return {
        ...(yield* draft.commit),
        path,
        settings,
      } satisfies SettingsOutput.SettingsResult;
    }).pipe(
      RepoError.draftFailed,
      Output.command({ result: SettingsOutput.SettingsResult, text: SettingsOutput.text }),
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
      args: "--public-scope @acme --dry-run",
      description: "Show what would be written, and write nothing",
    },
  ]),
);
