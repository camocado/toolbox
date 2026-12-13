/**
 * `init`, which sets a Repo up: it asks for each setting and writes the
 * settings file every other command reads.
 */
import { Effect, Option } from "effect";
import { Command, Flag } from "effect/cli";
import * as Ask from "@camocado/clikit/Ask";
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

/**
 * The command's name.
 *
 * @internal
 */
export const INIT = "init";

const privateScopeFlag = Flag.String("private-scope").pipe(
  Flag.withMetavar("scope"),
  Flag.withDescription("Scope private packages are named under (prompts when omitted)"),
  Flag.optional,
  Ask.ifMissing,
);

const publicScopeFlag = Flag.String("public-scope").pipe(
  Flag.withMetavar("scope"),
  Flag.withDescription("Scope public packages publish under (prompts when omitted)"),
  Flag.optional,
  Ask.ifMissing,
);

const tsCompilerCommandFlag = Flag.String("ts-compiler-command").pipe(
  Flag.withMetavar("command"),
  Flag.withDescription(
    "TypeScript compiler and its arguments, quoted as one and split on spaces (prompts when omitted)",
  ),
  Flag.optional,
  Ask.ifMissing,
);

/**
 * One setting: the one given, or else the answer to a question starting at the
 * current one, or at the one found before there is any. When nobody can
 * answer, the current one stays; one only found isn't taken, since nobody
 * confirmed it. A lookup that fails only costs the suggestion.
 */
const ask = Effect.fnUntraced(function* <A, DE extends Error, E, R>(
  options: Pick<Ask.StringOptions, "param" | "provided" | "message"> & {
    readonly current: A | undefined;
    readonly found: Effect.Effect<Option.Option<A>, E, R>;
    readonly decode: (input: string) => Effect.Effect<A, DE>;
    readonly show: (value: A) => string;
  },
) {
  const { current, found, decode, show, ...question } = options;
  const start =
    current ??
    (Option.isSome(question.provided)
      ? undefined
      : Option.getOrUndefined(yield* Effect.orElseSucceed(found, () => Option.none())));
  const shown = start === undefined ? undefined : show(start);
  return yield* Ask.String({
    ...question,
    ...(shown === undefined ? {} : { default: shown }),
    validate: (value) =>
      decode(value).pipe(
        Effect.as(value),
        Effect.mapError((error) => error.message),
      ),
  }).pipe(
    Effect.flatMap((answer) =>
      // Kept as it was: a compiler argument with a space in it wouldn't decode back.
      start !== undefined && answer === shown && Option.isNone(question.provided)
        ? Effect.succeed(start)
        : decode(answer),
    ),
    Effect.catchTag("MissingInput", (error) =>
      current === undefined ? Effect.fail(error) : Effect.succeed(current),
    ),
  );
});

/** @internal */
export const init = Command.make(
  INIT,
  {
    privateScope: privateScopeFlag,
    publicScope: publicScopeFlag,
    tsCompilerCommand: tsCompilerCommandFlag,
    dryRun: DryRun.flag,
  },
  (options) =>
    Effect.gen(function* () {
      const repo = yield* Repo.Repo;
      const draft = yield* Draft.Draft;
      const current = yield* SettingsFile.readPartial(repo.root);
      const scope = { decode: Model.decodeScope, show: (value: Settings.Scope) => value };
      const privateScope = yield* ask({
        ...scope,
        provided: options.privateScope,
        param: privateScopeFlag,
        message: "Private scope, for packages used only in this repo?",
        current: current.privateScope,
        found: Effect.map(repo.scopesInUse, (scopes) => scopes.private),
      });
      const publicScope = yield* ask({
        ...scope,
        provided: options.publicScope,
        param: publicScopeFlag,
        message: "Public scope, for packages published to npm?",
        current: current.publicScope,
        found: Effect.map(repo.scopesInUse, (scopes) => scopes.public),
      });
      const tsCompilerCommand = yield* ask({
        decode: Model.decodeCompilerCommand,
        show: Model.showCompilerCommand,
        provided: options.tsCompilerCommand,
        param: tsCompilerCommandFlag,
        message: "TypeScript compiler, with its arguments, such as effect-tsgo tsrs?",
        current: current.tsCompilerCommand,
        found: repo.installedCompiler,
      });
      const settings: Settings.Settings = { privateScope, publicScope, tsCompilerCommand };
      const path = yield* repo.holdSettings(settings);
      return { ...(yield* draft.commit), path, settings } satisfies SettingsOutput.Result;
    }).pipe(
      RepoError.draftFailed,
      Output.command({ result: SettingsOutput.Result, text: SettingsOutput.text }),
    ),
).pipe(
  DryRun.provide,
  Command.withDescription(
    `Set this repo up: ask for its settings and write them to ${Settings.FILE}, which every other command needs`,
  ),
  Options.examples([
    { args: "", description: "Answer each question, starting at what is set, in use or installed" },
    {
      args: '--private-scope @repo --public-scope @acme --ts-compiler-command "effect-tsgo tsrs"',
      description: "Set the repo up without being asked",
    },
    {
      args: "--public-scope @acme",
      description: "Set one by flag, and answer the other questions",
    },
    {
      args: '--private-scope @repo --public-scope @acme --ts-compiler-command "effect-tsgo tsrs" --dry-run',
      description: "Show what would be written, and write nothing",
    },
  ]),
);
