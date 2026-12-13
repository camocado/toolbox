/**
 * `init`, which sets a Repo up: it asks for each setting and writes the
 * settings file every other command reads.
 */
import { Effect, Option, Schema } from "effect";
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
import * as PlanOutput from "./plan-output.ts";

/**
 * The command's name.
 *
 * @internal
 */
export const INIT = "init";

/** @internal */
export const InitResult = Schema.Struct({
  ...Draft.Committed.fields,
  /** The settings file, absolute. */
  path: Schema.String,
  /** Every setting, changed or not. */
  settings: Settings.Settings,
});
/** @internal */
export interface InitResult extends Schema.Schema.Type<typeof InitResult> {}

const text = Effect.fnUntraced(function* (result: InitResult) {
  const show = yield* PlanOutput.show;
  const { privateScope, publicScope } = result.settings;
  return [
    ...(result.changes.length === 0
      ? [`${show.tag("Unchanged", "info")} ${show.path(result.path)}`]
      : yield* Draft.outputText(result)),
    `    privateScope ${show.style.code(privateScope)}`,
    `    publicScope  ${show.style.code(publicScope)}`,
  ];
});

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

/**
 * A scope setting: the one given, or else the answer to a question starting at
 * the current one, or at the one in use before there is any. When nobody can
 * answer, the current one stays; one only in use isn't taken, since nobody
 * confirmed it. A lookup that fails only costs the suggestion.
 */
const scopeSetting = Effect.fnUntraced(function* <E, R>(
  options: Pick<Ask.StringOptions, "param" | "provided" | "message"> & {
    readonly current: Settings.Scope | undefined;
    readonly inUse: Effect.Effect<Option.Option<Settings.Scope>, E, R>;
  },
) {
  const { current, inUse, ...question } = options;
  const start =
    current ??
    (Option.isSome(question.provided)
      ? undefined
      : Option.getOrUndefined(yield* Effect.orElseSucceed(inUse, () => Option.none())));
  return yield* Ask.String({
    ...question,
    ...(start === undefined ? {} : { default: start }),
    validate: (value) => Model.decodeScope(value).pipe(Effect.mapError((error) => error.message)),
  }).pipe(
    Effect.flatMap(Model.decodeScope),
    Effect.catchTag("MissingInput", (error) =>
      current === undefined ? Effect.fail(error) : Effect.succeed(current),
    ),
  );
});

/** @internal */
export const init = Command.make(
  INIT,
  { privateScope: privateScopeFlag, publicScope: publicScopeFlag, dryRun: DryRun.flag },
  (options) =>
    Effect.gen(function* () {
      const repo = yield* Repo.Repo;
      const draft = yield* Draft.Draft;
      const current = yield* SettingsFile.readPartial(repo.root);
      const privateScope = yield* scopeSetting({
        provided: options.privateScope,
        param: privateScopeFlag,
        message: "Private scope, for packages used only in this repo?",
        current: current.privateScope,
        inUse: Effect.map(repo.scopesInUse, (scopes) => scopes.private),
      });
      const publicScope = yield* scopeSetting({
        provided: options.publicScope,
        param: publicScopeFlag,
        message: "Public scope, for packages published to npm?",
        current: current.publicScope,
        inUse: Effect.map(repo.scopesInUse, (scopes) => scopes.public),
      });
      const settings: Settings.Settings = { privateScope, publicScope };
      const path = yield* SettingsFile.hold(repo.root, settings);
      return { ...(yield* draft.commit), path, settings } satisfies InitResult;
    }).pipe(RepoError.draftFailed, Output.command({ result: InitResult, text })),
).pipe(
  DryRun.provide,
  Command.withDescription(
    `Set this repo up: ask for its settings and write them to ${Settings.FILE}, which every other command needs`,
  ),
  Options.examples([
    { args: "", description: "Answer each question, starting at what is set or in use" },
    {
      args: "--private-scope @repo --public-scope @acme",
      description: "Set the repo up without being asked",
    },
    {
      args: "--public-scope @acme --no-input",
      description: "Change one setting, and keep the rest",
    },
    {
      args: "--private-scope @repo --public-scope @acme --dry-run",
      description: "Show what would be written, and write nothing",
    },
  ]),
);
