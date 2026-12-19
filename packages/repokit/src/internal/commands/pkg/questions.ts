/**
 * The `pkg` commands' own questions: a new package's kind, visibility, folder
 * and name.
 */
import { Effect, Option, Schema } from "effect";
import { Flag } from "effect/cli";
import * as Model from "../../repo/model.ts";
import * as Repo from "../../repo/repo.ts";
import * as RepoError from "../../repo/repo-error.ts";
import * as Workspaces from "../../repo/workspaces.ts";
import * as Ask from "@camocado/clikit/Ask";
import * as CliKitError from "@camocado/clikit/CliKitError";
import * as Options from "../options.ts";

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

/** @internal */
export const kindFlag = Flag.Literals("kind", Model.NewKind.literals).pipe(
  Flag.withDescription("library: a package other code imports (prompts when omitted)"),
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
    choices: Effect.succeed(Model.NewKind.literals),
    what: "kinds of package",
  });
  // One of the choices, so decoding only gives it back its type.
  return yield* Schema.decodeUnknownEffect(Model.NewKind)(kind).pipe(Effect.orDie);
});

/** @internal */
export const visibilityFlag = Flag.Literals("visibility", Model.Visibility.literals).pipe(
  Flag.withDescription(
    "public: published to npm, in the repo's public scope; private: used only inside the repo (prompts when omitted; private when nobody can answer)",
  ),
  Flag.optional,
  // Asked whenever it is missing, but not needed: marked `ifMissing`, the command
  // to run instead would ask for it, when leaving it out means private.
  Ask.conditionally,
);

/**
 * A new package's visibility: the one given, or else one picked, private
 * first. When nobody can answer it is private, so nothing is made public by
 * accident.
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
  }).pipe(Effect.catchIf(Schema.is(CliKitError.MissingInput), () => Effect.succeed("private")));
  return yield* Schema.decodeUnknownEffect(Model.Visibility)(visibility).pipe(Effect.orDie);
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
