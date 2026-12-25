/**
 * `init`, which sets a Repo up: it finds the compiler settings in the root
 * `package.json`, asks for the rest, and writes the settings file every other
 * command reads.
 */
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Command from "effect/cli/Command";
import * as Ask from "@camocado/clikit/Ask";
import * as CliKit from "@camocado/clikit/CliKit";
import * as CliKitError from "@camocado/clikit/CliKitError";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Output from "@camocado/clikit/Output";
import * as WorkspacePattern from "@camocado/clikit/repo/WorkspacePattern";
import * as Members from "../repo/Members.ts";
import * as Model from "../repo/Model.ts";
import * as Packages from "../repo/Packages.ts";
import * as RepoError from "../repo/RepoError.ts";
import * as Settings from "../repo/Settings.ts";
import * as SettingsFile from "../repo/SettingsFile.ts";
import * as Skills from "../repo/Skills.ts";
import * as TsCompiler from "../repo/TsCompiler.ts";
import * as Options from "./internal/options.ts";
import * as PlanOutput from "./internal/planOutput.ts";
import * as SettingFlags from "./internal/settingFlags.ts";
import * as SettingsOutput from "./internal/settingsOutput.ts";

const INIT = "init";

/** repokit's Package skill, which `init` looks for. */
const REPOKIT_SKILL = "camocado-repokit";

/** Links the Package skills of the Repo's dependencies into it: a person's to run (ADR-0010). */
const SYNC_SKILLS = "vpx skills sync -y";

const settingFlags = SettingFlags.make("prompts when omitted");
/** In the order they are asked, which a refusal names them in. */
const flags = {
  privateScope: Ask.ifMissing(settingFlags.privateScope),
  publicScope: Ask.ifMissing(settingFlags.publicScope),
};

/** When nobody can answer, the `current` setting stays; without one, the question's failure does. */
const keeping =
  <A>(current: A | undefined) =>
  <E, R>(answer: Effect.Effect<A, E | CliKitError.MissingInput, R>) =>
    Effect.catchIf(answer, Schema.is(CliKitError.MissingInput), (error) =>
      current === undefined ? Effect.fail(error) : Effect.succeed(current),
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
      : yield* found.pipe(
          Effect.orElseSucceed(() => Option.none<A>()),
          Effect.map(Option.getOrUndefined),
        ));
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
    keeping(current),
  );
});

/**
 * The compiler settings: those set, and the rest from what the root's
 * `package.json` lists. Never asked, and never changed once set. Fails when
 * the compiler is neither set nor listed.
 */
const compilerSettings = Effect.fnUntraced(function* (current: SettingsFile.PartialSettings) {
  const { tsCompiler, effectTsGo } = current;
  if (tsCompiler !== undefined && effectTsGo !== undefined) {
    return { tsCompiler, effectTsGo };
  }
  const { root, at } = yield* Members.Members;
  const listed = TsCompiler.listed((yield* at(root)).manifest);
  const found = tsCompiler ?? Option.getOrUndefined(listed.tsCompiler);
  if (found === undefined) {
    return yield* RepoError.NoCompilerListed.make();
  }
  return { tsCompiler: found, effectTsGo: effectTsGo ?? listed.effectTsGo };
});

/**
 * The command that sets a Repo up, as an error names it: `rk init`.
 */
export const initCommand = Effect.map(Ask.CommandTree, (cli) => `${cli.name} ${INIT}`);

/**
 * Fails `command` before it runs, and before its Repo loads, inside a Repo
 * already set up: CliKit's `Root` is the folder it was run in, except there,
 * where it is that Repo's.
 */
export const refuseInsideRepo = <const Name extends string, Input, ContextInput, E, R>(
  command: Command.Command<Name, Input, ContextInput, E, R>,
) =>
  Command.provideEffectDiscard(
    command,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* CliKit.Root;
      const cwd = (yield* Path.Path).resolve();
      // As CliKit resolves the root: one that can't be is used as it is.
      const folder = yield* fs.realPath(cwd).pipe(Effect.orElseSucceed(() => cwd));
      if (folder !== root) {
        return yield* RepoError.InsideRepo.make({ folder, root, initCommand: yield* initCommand });
      }
    }),
  );

/**
 * Suggests syncing skills whenever repokit's isn't in the Repo, whether the
 * run sets it up or changes its settings. A lookup that fails only costs
 * leaving the suggestion in.
 */
const advice = Effect.fnUntraced(function* () {
  if (yield* Effect.orElseSucceed(Skills.has(REPOKIT_SKILL), () => false)) {
    return [];
  }
  const { style, tag } = yield* PlanOutput.show;
  return [
    `${tag("next", "info")} to give agents the skills of @camocado/* packages, for the versions installed, link them in: ${style.code(SYNC_SKILLS)}, with -r in a monorepo`,
  ];
});

/** The `init` command. */
export const init = Command.make(
  INIT,
  {
    ...flags,
    dryRun: DryRun.flag,
  },
  (options) =>
    Effect.gen(function* () {
      const { root, patterns } = yield* Members.Members;
      // One that excludes lists no package.
      if ((yield* patterns).every((one) => Option.isSome(WorkspacePattern.excluded(one)))) {
        return yield* RepoError.NoWorkspacePatterns.make({
          root,
          initCommand: yield* initCommand,
        });
      }
      const current = yield* SettingsFile.readPartial(root);
      // First, so a Repo that lists no compiler fails before any question.
      const compiler = yield* compilerSettings(current);
      const scope = { decode: Model.decodeScope, show: (value: Settings.Scope) => value };
      const privateScope = yield* ask({
        ...scope,
        provided: options.privateScope,
        param: flags.privateScope,
        message: "Private scope, for packages used only in this repo?",
        current: current.privateScope,
        found: Effect.map(Packages.scopesInUse, (scopes) => scopes.private),
      });
      const publicScope = yield* ask({
        ...scope,
        provided: options.publicScope,
        param: flags.publicScope,
        message: "Public scope, for packages published to npm?",
        current: current.publicScope,
        found: Effect.map(Packages.scopesInUse, (scopes) => scopes.public),
      });
      return yield* SettingsOutput.commit({
        privateScope,
        publicScope,
        ...compiler,
      });
    }).pipe(
      RepoError.fromPlatformError,
      Output.command({ result: SettingsOutput.Result, text: SettingsOutput.text, advice }),
    ),
).pipe(
  DryRun.provide,
  Command.withDescription(
    `Set this repo up, run in its root: find its compiler in the root package.json, ask for the other settings, and write them to ${Settings.FILE}, which every other command needs`,
  ),
  Options.examples([
    { args: "", description: "Answer each question, starting at what is set or in use" },
    {
      args: "--private-scope @repo --public-scope @acme",
      description: "Set the repo up without being asked",
    },
    {
      args: "--public-scope @acme",
      description: "Set one by flag, and answer the other questions",
    },
    {
      args: "--private-scope @repo --public-scope @acme --dry-run",
      description: "Show what would be written, and write nothing",
    },
  ]),
);
