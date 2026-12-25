/**
 * The `pkg` commands' own questions: a new package's kind, visibility, folder
 * and name, and whether the root links a new CLI.
 */
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Flag from "effect/cli/Flag";
import * as Members from "../../../repo/Members.ts";
import * as Model from "../../../repo/Model.ts";
import * as Packages from "../../../repo/Packages.ts";
import * as RepoError from "../../../repo/RepoError.ts";
import * as Settings from "../../../repo/Settings.ts";
import * as Workspaces from "../../../repo/Workspaces.ts";
import * as Ask from "@camocado/clikit/Ask";
import * as Style from "@camocado/clikit/Style";
import * as Options from "../options.ts";

/** Decodes a new package's name, refusing a scope other than the one `visibility` gives it. */
const nameDecoder = Effect.fnUntraced(function* (visibility: Model.Visibility) {
  const settings = yield* Settings.Current;
  return (value: string) =>
    Model.decodeNewPackageName(value).pipe(
      Effect.tap((name) => Packages.fullName({ name, visibility, settings })),
    );
});

/**
 * Fails for a name given that `choosePackageName` would refuse, so that nothing
 * more is asked about a package that can't be created. Does nothing until both
 * the name and the visibility are known.
 *
 * @internal
 */
export const checkGivenName = Effect.fnUntraced(function* (given: {
  readonly name: Option.Option<string>;
  readonly visibility: Option.Option<Model.Visibility>;
}) {
  if (Option.isSome(given.name) && Option.isSome(given.visibility)) {
    const decode = yield* nameDecoder(given.visibility.value);
    yield* decode(given.name.value);
  }
});

/**
 * A new package's name, `<name>`: the one given, or else the answer. The
 * question holds the scope `visibility` gives it, so a person types only the
 * rest. Either may give the full name, but not in another scope.
 *
 * @internal
 */
export const choosePackageName = Effect.fnUntraced(function* (options: {
  readonly provided: Option.Option<string>;
  readonly visibility: Model.Visibility;
}) {
  const { provided, visibility } = options;
  const scope = Settings.scopeFor({ settings: yield* Settings.Current, visibility });
  const decode = yield* nameDecoder(visibility);
  const answer = yield* Ask.String({
    provided,
    message: `Package name: ${scope}/`,
    param: Options.nameArgument,
    validate: (value) =>
      decode(value).pipe(
        Effect.as(value),
        Effect.mapError((error) =>
          error._tag === "InvalidName" ? `Invalid name — ${RepoError.nameHint}` : error.message,
        ),
      ),
  });
  return yield* decode(answer);
});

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
export const chooseKind = (provided: Option.Option<Model.NewKind>) =>
  Ask.Select({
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

/** @internal */
export const visibilityFlag = Flag.Literals("visibility", Model.Visibility.literals).pipe(
  Flag.withDescription(
    "public: published to npm, in the repo's public scope; private: used only inside the repo, in its private scope (prompts when omitted)",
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
export const chooseVisibility = (provided: Option.Option<Model.Visibility>) =>
  Ask.Select({
    provided,
    param: visibilityFlag,
    message: "Private or public?",
    choices: Effect.succeed([
      { title: "private", value: "private" as const, description: "used only inside the repo" },
      { title: "public", value: "public" as const, description: "published to npm" },
    ]),
    what: "visibilities",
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
 * or else asked, saying what each answer does.
 *
 * @internal
 */
export const chooseLink = Effect.fnUntraced(function* (options: {
  readonly provided: Option.Option<boolean>;
  /** What the CLI runs as. */
  readonly command: string;
}) {
  const { provided, command } = options;
  const style = yield* Style.Style;
  return yield* Ask.Select({
    provided,
    param: linkFlag,
    message: "Install it in this repo?",
    choices: Effect.succeed([
      {
        title: "yes",
        value: true,
        description: `lists ${style.code(command)} in the root's ${style.code("package.json")}, so ${style.code(`vp exec ${command}`)} runs it`,
      },
      {
        title: "no",
        value: false,
        description: "leaves the root as it is, and you run it by its path",
      },
    ]),
    what: "answers",
  });
});

/** @internal */
export const dirFlag = Flag.String("dir").pipe(
  Flag.withDescription(
    `Folder to create it in, from the repo's root, one under ${Workspaces.WHERE} a Workspace pattern reaches (prompts when there are several)`,
  ),
  Flag.optional,
  Ask.conditionally,
);

/**
 * The folder a new package goes in, from the root: the one given, or the only
 * one under `packages/` the Workspace patterns name, or else one picked from
 * them. Fails with `RepoError.UnmanagedDir` for one they don't reach.
 *
 * @internal
 */
export const chooseDir = Effect.fnUntraced(function* (provided: Option.Option<string>) {
  const { root, dirOf } = yield* Members.Members;
  const path = yield* Path.Path;
  const dirs = yield* Workspaces.newPackageDirs;
  if (Option.isSome(provided)) {
    // However it is written, such as with a `./` before it or a `..` in it.
    const dir = dirOf(path.resolve(root, provided.value)).relative;
    return (yield* Workspaces.takesNewPackage(dir))
      ? dir
      : yield* RepoError.UnmanagedDir.make({ dir: provided.value, available: dirs });
  }
  const [only, ...others] = dirs;
  if (only !== undefined && others.length === 0) {
    return only;
  }
  return yield* Ask.Select({
    provided,
    param: dirFlag,
    message: "Which folder?",
    choices: Effect.succeed(dirs),
    what: `folder for a new package in ${Workspaces.WHERE}`,
  });
});
