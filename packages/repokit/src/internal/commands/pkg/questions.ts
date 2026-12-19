/**
 * The `pkg` commands' own questions: a new package's kind, visibility, folder
 * and name.
 */
import { Console, Effect, Option, Schema } from "effect";
import { Flag } from "effect/cli";
import * as Model from "../../repo/model.ts";
import * as Repo from "../../repo/repo.ts";
import * as RepoError from "../../repo/repo-error.ts";
import * as Workspaces from "../../repo/workspaces.ts";
import * as Ask from "@camocado/clikit/Ask";
import { LinkWithoutCli } from "../errors.ts";
import * as Options from "../options.ts";
import * as PlanOutput from "../plan-output.ts";

/**
 * The question for a new package's name, `<name>`.
 *
 * @internal
 */
export const packageName: Omit<Ask.StringOptions, "provided"> = {
  message: "Package name?",
  param: Options.nameArgument,
  validate: (value) =>
    Model.decodeNewPackageName(value).pipe(
      Effect.as(value),
      Effect.mapError((error) =>
        error._tag === "InvalidScope" ? error.message : `Invalid name — ${RepoError.nameHint}`,
      ),
    ),
};

/** What each kind of package is. */
const kinds = {
  library: "a package other code imports",
  cli: "a package that is only run",
} satisfies Record<Model.NewKind, string>;

/** @internal */
export const kindFlag = Flag.Literals("kind", Model.NewKind.literals).pipe(
  Flag.withDescription(`library: ${kinds.library}; cli: ${kinds.cli} (prompts when omitted)`),
  Flag.optional,
  Ask.ifMissing,
);

/**
 * A new package's kind: the one given, or else one picked.
 *
 * @internal
 */
export const chooseKind = Effect.fnUntraced(function* (provided: Option.Option<Model.NewKind>) {
  const kind = yield* Ask.Select({
    provided,
    param: kindFlag,
    message: "Which kind of package?",
    choices: Effect.succeed(
      Model.NewKind.literals.map((kind) => ({
        title: kind,
        value: kind,
        description: kinds[kind],
      })),
    ),
    what: "kinds of package",
  });
  // One of the choices, so decoding only gives it back its type.
  return yield* Schema.decodeUnknownEffect(Model.NewKind)(kind).pipe(Effect.orDie);
});

/** @internal */
export const visibilityFlag = Flag.Literals("visibility", Model.Visibility.literals).pipe(
  Flag.withDescription(
    "public: published to npm, in the repo's public scope; private: used only inside the repo (prompts when omitted)",
  ),
  Flag.optional,
  Ask.ifMissing,
);

/**
 * A new package's visibility: the one given, or else one picked, private
 * first. There is no default: a package is made public, or not, on purpose.
 *
 * @internal
 */
export const chooseVisibility = Effect.fnUntraced(function* (
  provided: Option.Option<Model.Visibility>,
) {
  const visibility = yield* Ask.Select({
    provided,
    param: visibilityFlag,
    message: "Private or public?",
    choices: Effect.succeed([
      { title: "private", value: "private", description: "used only inside the repo" },
      { title: "public", value: "public", description: "published to npm" },
    ]),
    what: "visibilities",
  });
  return yield* Schema.decodeUnknownEffect(Model.Visibility)(visibility).pipe(Effect.orDie);
});

/** @internal */
export const linkFlag = Flag.Boolean("link").pipe(
  Flag.withDescription(
    "For a CLI, list it in the root's devDependencies, so it runs by name; --no-link leaves the root as it is (prompts when omitted)",
  ),
  Flag.optional,
  Ask.conditionally,
);

/**
 * Whether the root lists a new CLI, so pnpm links its command: what was given,
 * or else asked, saying first what a yes does. Never asked for a Library, for
 * which `--link` fails with `LinkWithoutCli`.
 *
 * @internal
 */
export const chooseLink = Effect.fnUntraced(function* (options: {
  readonly provided: Option.Option<boolean>;
  readonly kind: Model.NewKind;
  /** What the CLI runs as. */
  readonly command: string;
}) {
  const { provided, kind, command } = options;
  if (kind !== "cli") {
    return Option.contains(provided, true) ? yield* new LinkWithoutCli() : false;
  }
  return yield* Ask.Toggle({
    provided,
    param: linkFlag,
    intro: Effect.flatMap(PlanOutput.show, ({ style }) =>
      Console.error(
        `Yes adds ${style.code(command)} to the devDependencies in the root's package.json, so ${style.code(`vp exec ${command}`)} runs it from anywhere in the repo. No leaves the root as it is, and you run it by its path.`,
      ),
    ),
    message: "Install it in this repo?",
    initial: true,
    active: "yes",
    inactive: "no",
  });
});

/** @internal */
export const folderFlag = Flag.String("folder").pipe(
  Flag.withDescription(
    `Folder to create it in, from the repo's root, one under ${Workspaces.WHERE} a Workspace pattern reaches (prompts when there are several)`,
  ),
  Flag.optional,
  Ask.conditionally,
);

/**
 * The folder a new package goes in, from the root: the one given, or the only
 * one under `packages/` the Workspace patterns reach, or else one picked from
 * them. Fails with `RepoError.UnmanagedFolder` for one they don't reach.
 *
 * @internal
 */
export const chooseFolder = Effect.fnUntraced(function* (provided: Option.Option<string>) {
  const folders = yield* (yield* Repo.Repo).newPackageFolders;
  const [only, ...others] = folders;
  if (Option.isSome(provided) && only !== undefined) {
    const folder = Workspaces.trimmed(provided.value);
    return folders.includes(folder)
      ? folder
      : yield* new RepoError.UnmanagedFolder({ folder: provided.value, available: folders });
  }
  if (only !== undefined && others.length === 0) {
    return only;
  }
  return yield* Ask.Select({
    provided: Option.none(),
    param: folderFlag,
    message: "Which folder?",
    choices: Effect.succeed(folders),
    what: `folder for a new package in ${Workspaces.WHERE}`,
  });
});
