/**
 * `init`, which sets a Repo up: it finds the compiler settings in the root
 * `package.json`, asks for the rest, and writes the settings file every other
 * command reads.
 */
import { Effect, Option, Path, Schema } from "effect";
import { Command } from "effect/cli";
import * as Ask from "@camocado/clikit/Ask";
import * as CliKitError from "@camocado/clikit/CliKitError";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Output from "@camocado/clikit/Output";
import * as Model from "../repo/model.ts";
import * as Repo from "../repo/repo.ts";
import * as RepoError from "../repo/repo-error.ts";
import * as Settings from "../repo/settings.ts";
import * as SettingsFile from "../repo/settings-file.ts";
import * as Options from "./options.ts";
import * as SettingFlags from "./setting-flags.ts";
import * as SettingsOutput from "./settings-output.ts";
import * as ManagedPatterns from "./managed-patterns.ts";

/**
 * The command's name.
 *
 * @internal
 */
export const INIT = "init";

const settingFlags = SettingFlags.make("prompts when omitted");
/** In the order they are asked, which a refusal names them in. */
const flags = {
  privateScope: Ask.ifMissing(settingFlags.privateScope),
  publicScope: Ask.ifMissing(settingFlags.publicScope),
  workspaces: Ask.ifMissing(settingFlags.workspaces),
  aiDocs: Ask.ifMissing(settingFlags.aiDocs),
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
    keeping(current),
  );
});

/**
 * The managed patterns: those given, or else those picked from what the
 * workspace has, starting at the current ones, or at all of them before there
 * are any. A current one the workspace no longer has is offered too, marked, so
 * dropping it is the person's choice. When nobody can answer, the current ones
 * stay.
 */
const askWorkspaces = Effect.fnUntraced(function* (options: {
  readonly provided: ReadonlyArray<string>;
  readonly current: Settings.Workspaces | undefined;
}) {
  const { provided, current } = options;
  const given = yield* ManagedPatterns.decodeGiven(provided);
  if (Option.isSome(given)) {
    return given.value;
  }
  const { manageablePatterns } = yield* Repo.Repo;
  return yield* Ask.MultiSelect({
    provided,
    param: flags.workspaces,
    message: "Which Workspace patterns hold the packages rk may change?",
    choices: Effect.map(manageablePatterns, (patterns) => [
      ...patterns.map((pattern) => ({
        title: pattern,
        value: pattern,
        selected: current === undefined || current.includes(pattern),
      })),
      ...(current ?? [])
        .filter((pattern) => !patterns.includes(pattern))
        .map((pattern) => ({
          title: `${pattern} (no longer in the workspace)`,
          value: pattern,
          selected: true,
        })),
    ]),
    what: "Workspace patterns with a wildcard",
    min: 1,
  }).pipe(
    Effect.flatMap((picked) =>
      // Picks come back in the workspace's order: the same ones keep the order they were written in.
      current !== undefined &&
      picked.length === current.length &&
      picked.every((pattern) => current.includes(pattern))
        ? Effect.succeed(current)
        : // `min` holds the picks to one or more.
          Effect.orDie(Schema.decodeUnknownEffect(Settings.Workspaces)(picked)),
    ),
    keeping(current),
  );
});

/** Where AI docs are by convention, in a Repo that has that folder. */
const conventionalAiDocs = Effect.fnUntraced(function* (root: string) {
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  return (yield* draft.exists(path.join(root, "ai-docs")))
    ? Option.some<Settings.AiDocs>(["ai-docs/*"])
    : Option.none<Settings.AiDocs>();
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
  const listed = yield* (yield* Repo.Repo).listedCompiler;
  const found = tsCompiler ?? Option.getOrUndefined(listed.tsCompiler);
  if (found === undefined) {
    return yield* new RepoError.NoCompilerListed();
  }
  return { tsCompiler: found, effectTsGo: effectTsGo ?? listed.effectTsGo };
});

/** @internal */
export const init = Command.make(
  INIT,
  {
    ...flags,
    dryRun: DryRun.flag,
  },
  (options) =>
    Effect.gen(function* () {
      const repo = yield* Repo.Repo;
      const current = yield* SettingsFile.readPartial(repo.root);
      // First, so a Repo that lists no compiler fails before any question.
      const compiler = yield* compilerSettings(current);
      const scope = { decode: Model.decodeScope, show: (value: Settings.Scope) => value };
      const privateScope = yield* ask({
        ...scope,
        provided: options.privateScope,
        param: flags.privateScope,
        message: "Private scope, for packages used only in this repo?",
        current: current.privateScope,
        found: Effect.map(repo.scopesInUse, (scopes) => scopes.private),
      });
      const publicScope = yield* ask({
        ...scope,
        provided: options.publicScope,
        param: flags.publicScope,
        message: "Public scope, for packages published to npm?",
        current: current.publicScope,
        found: Effect.map(repo.scopesInUse, (scopes) => scopes.public),
      });
      const workspaces = yield* askWorkspaces({
        provided: options.workspaces,
        current: current.workspaces,
      });
      const aiDocs = yield* ask({
        decode: Model.decodeAiDocs,
        show: Model.showAiDocs,
        provided: options.aiDocs,
        param: flags.aiDocs,
        message: "Folders of AI docs, as patterns such as ai-docs/*, or empty for none?",
        current: current.aiDocs,
        found: conventionalAiDocs(repo.root),
      });
      return yield* SettingsOutput.commit({
        privateScope,
        publicScope,
        workspaces,
        ...compiler,
        aiDocs,
      });
    }).pipe(
      RepoError.draftFailed,
      Output.command({ result: SettingsOutput.Result, text: SettingsOutput.text }),
    ),
).pipe(
  DryRun.provide,
  Command.withDescription(
    `Set this repo up: find its compiler in the root package.json, ask for the other settings, and write them to ${Settings.FILE}, which every other command needs`,
  ),
  Options.examples([
    { args: "", description: "Answer each question, starting at what is set or in use" },
    {
      args: '--private-scope @repo --public-scope @acme --workspaces "libs/*" --ai-docs "ai-docs/*"',
      description: "Set the repo up without being asked",
    },
    {
      args: "--public-scope @acme",
      description: "Set one by flag, and answer the other questions",
    },
    {
      args: '--private-scope @repo --public-scope @acme --workspaces "libs/*" --ai-docs "ai-docs/*" --dry-run',
      description: "Show what would be written, and write nothing",
    },
  ]),
);
