/**
 * The `pkg` commands' own questions: a new package's name, and its folder.
 */
import { Effect, Option } from "effect";
import { Flag } from "effect/cli";
import * as Model from "../../repo/model.ts";
import * as Repo from "../../repo/repo.ts";
import * as RepoError from "../../repo/repo-error.ts";
import * as Settings from "../../repo/settings.ts";
import * as Workspaces from "../../repo/workspaces.ts";
import * as Ask from "@camocado/clikit/Ask";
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
export const folderFlag = Flag.String("folder").pipe(
  Flag.withDescription(
    "Folder to create it in, from the repo's root, one the managed Workspace patterns reach (prompts when there are several)",
  ),
  Flag.optional,
  Ask.conditionally,
);

/**
 * The folder a new package goes in, from the root: the one given, or the only
 * one the managed patterns reach, or else one picked from them. Fails with
 * `RepoError.UnmanagedFolder` for one they don't reach.
 *
 * @internal
 */
export const chooseFolder = Effect.fnUntraced(function* (provided: Option.Option<string>) {
  const { workspaces } = yield* Settings.Current;
  const inWorkspace = yield* (yield* Repo.Repo).manageablePatterns;
  // One the workspace no longer has would leave the package out of the Repo.
  const folders = Workspaces.foldersIn(
    workspaces.filter((pattern) => inWorkspace.includes(pattern)),
  );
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
    what: `folder for a new package in ${Settings.showWorkspaces(workspaces)}`,
  });
});
