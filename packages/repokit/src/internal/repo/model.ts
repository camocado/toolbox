/**
 * The names a person gives a command: package names, scopes and visibility, and
 * an area's name and purpose, and decoding them from what was typed.
 */
import { Effect, type Path, Schema } from "effect";
import * as RepoError from "./repo-error.ts";
import * as Settings from "./settings.ts";

/**
 * A package's directory name in its folder: lowercase kebab-case, no scope.
 *
 * **When to use**
 *
 * Decode a name a person typed with `decodePackageName`, which trims it first
 * and fails with `RepoError.InvalidName`.
 *
 * @internal
 */
export const PackageName = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)),
  Schema.brand("PackageName"),
);
/**
 * A package's directory name in its folder: lowercase kebab-case, no scope.
 *
 * @internal
 */
export type PackageName = typeof PackageName.Type;

/**
 * Decodes a package name as a person typed it.
 *
 * **Details**
 *
 * The input is trimmed first, so an argument and a prompt answer accept the same
 * input. Fails with `RepoError.InvalidName`, which names the input as given.
 *
 * @internal
 */
export const decodePackageName = (
  input: string,
): Effect.Effect<PackageName, RepoError.InvalidName> =>
  Schema.decodeEffect(PackageName)(input.trim()).pipe(
    Effect.mapError(() => new RepoError.InvalidName({ input })),
  );

/**
 * An existing package as a person names it: its `package.json` name, scope
 * included. Trimmed and never empty; which package has it is for a lookup in
 * the Repo to say.
 *
 * **When to use**
 *
 * Decode what was typed with `decodePackageRef`, which trims it first and
 * fails with `RepoError.InvalidName`.
 *
 * @internal
 */
export const PackageRef = Schema.String.pipe(
  Schema.check(Schema.isTrimmed(), Schema.isNonEmpty()),
  Schema.brand("PackageRef"),
);
/**
 * An existing package as a person names it: its `package.json` name.
 *
 * @internal
 */
export type PackageRef = typeof PackageRef.Type;

/**
 * Decodes an existing package's name as a person typed it.
 *
 * **Details**
 *
 * The input is trimmed first. Fails with `RepoError.InvalidName`, which names
 * the input as given, when nothing is left.
 *
 * @internal
 */
export const decodePackageRef = (input: string): Effect.Effect<PackageRef, RepoError.InvalidName> =>
  Schema.decodeEffect(PackageRef)(input.trim()).pipe(
    Effect.mapError(() => new RepoError.InvalidName({ input })),
  );

/**
 * A new package's name as a person gives it: bare, such as `widget`, or in a
 * scope, such as `@repo/widget`.
 *
 * @internal
 */
export interface NewPackageName {
  /**
   * The scope it was given in, which must be the one its visibility names it
   * into; none for a bare name, which is named into that scope.
   */
  readonly scope: Settings.Scope | undefined;
  /** The name without its scope, which is its directory in its folder. */
  readonly name: PackageName;
}

/**
 * Decodes a new package's name as a person typed it: `widget`, or
 * `@repo/widget`, split into its scope and its directory name.
 *
 * **Details**
 *
 * The input is trimmed first. A scope npm wouldn't accept fails with
 * `RepoError.InvalidScope`, naming the scope as given; a name that isn't
 * lowercase kebab-case fails with `RepoError.InvalidName`, naming the input.
 *
 * @internal
 */
export const decodeNewPackageName = (
  input: string,
): Effect.Effect<NewPackageName, RepoError.InvalidName | RepoError.InvalidScope> => {
  const trimmed = input.trim();
  const invalidName = () => new RepoError.InvalidName({ input });
  const decodeName = (name: string) =>
    Schema.decodeEffect(PackageName)(name).pipe(Effect.mapError(invalidName));
  if (!trimmed.startsWith("@")) {
    return Effect.map(decodeName(trimmed), (name) => ({ scope: undefined, name }));
  }
  const slash = trimmed.indexOf("/");
  const scope = slash === -1 ? trimmed : trimmed.slice(0, slash);
  return Effect.all({
    scope: Schema.decodeEffect(Settings.Scope)(scope).pipe(
      Effect.mapError(() => new RepoError.InvalidScope({ input: scope })),
    ),
    name: decodeName(slash === -1 ? "" : trimmed.slice(slash + 1)),
  });
};

/**
 * Decodes an npm scope as a person typed it.
 *
 * **Details**
 *
 * The input is trimmed, and the `@` is added when it was left off, before it is
 * validated. Fails with `RepoError.InvalidScope`, which names the input as given.
 *
 * @internal
 */
export const decodeScope = (
  input: string,
): Effect.Effect<Settings.Scope, RepoError.InvalidScope> => {
  const trimmed = input.trim();
  return Schema.decodeEffect(Settings.Scope)(
    trimmed.startsWith("@") ? trimmed : `@${trimmed}`,
  ).pipe(Effect.mapError(() => new RepoError.InvalidScope({ input })));
};

/**
 * Decodes a compiler command as a person typed it: split on spaces, so an
 * argument that contains one can only be written in the settings file. Fails
 * with `RepoError.EmptyCompilerCommand` when nothing is left.
 *
 * @internal
 */
export const decodeCompilerCommand = (
  input: string,
): Effect.Effect<Settings.CompilerCommand, RepoError.EmptyCompilerCommand> =>
  Schema.decodeUnknownEffect(Settings.CompilerCommand)(
    input.split(" ").filter((part) => part !== ""),
  ).pipe(Effect.mapError(() => new RepoError.EmptyCompilerCommand()));

/**
 * A compiler command on one line. An argument that contains a space doesn't
 * decode back from it.
 *
 * @internal
 */
export const showCompilerCommand = (command: Settings.CompilerCommand): string => command.join(" ");

/**
 * Decodes the patterns for folders of AI docs as a person typed them: split on
 * spaces, so a pattern that contains one can only be written in the settings
 * file. Nothing typed is none. Fails with `RepoError.InvalidAiDocsPattern`,
 * naming the first malformed one.
 *
 * @internal
 */
export const decodeAiDocs = (
  input: string,
): Effect.Effect<Settings.AiDocs, RepoError.InvalidAiDocsPattern> =>
  Effect.forEach(
    input.split(" ").filter((part) => part !== ""),
    (pattern) =>
      Schema.decodeEffect(Settings.AiDocsPattern)(pattern).pipe(
        Effect.mapError(() => new RepoError.InvalidAiDocsPattern({ pattern })),
      ),
  );

/**
 * The patterns for folders of AI docs on one line. One that contains a space
 * doesn't decode back from it.
 *
 * @internal
 */
export const showAiDocs = (patterns: Settings.AiDocs): string => patterns.join(" ");

/**
 * An area's name, which is its folder's in `work/`: lowercase and hyphenated.
 *
 * @internal
 */
export const AreaName = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)),
  Schema.brand("AreaName"),
);
/**
 * An area's name, which is its folder's in `work/`: lowercase and hyphenated.
 *
 * @internal
 */
export type AreaName = typeof AreaName.Type;

/**
 * Decodes an area's name as a person typed it, trimmed first. Fails with
 * `RepoError.InvalidAreaName`, which names the input as given.
 *
 * @internal
 */
export const decodeAreaName = (input: string): Effect.Effect<AreaName, RepoError.InvalidAreaName> =>
  Schema.decodeEffect(AreaName)(input.trim()).pipe(
    Effect.mapError(() => new RepoError.InvalidAreaName({ input })),
  );

/**
 * What an area holds and when to open it, on one line: the end of a list item
 * in `work/ROUTER.md`.
 *
 * @internal
 */
export const AreaPurpose = Schema.String.pipe(
  Schema.check(Schema.isTrimmed(), Schema.isPattern(/^[^\r\n]+$/)),
  Schema.brand("AreaPurpose"),
);
/**
 * What an area holds and when to open it, on one line.
 *
 * @internal
 */
export type AreaPurpose = typeof AreaPurpose.Type;

/**
 * Decodes an area's purpose as a person typed it, trimmed first. Fails with
 * `RepoError.InvalidAreaPurpose` when nothing is left, or more than one line.
 *
 * @internal
 */
export const decodeAreaPurpose = (
  input: string,
): Effect.Effect<AreaPurpose, RepoError.InvalidAreaPurpose> =>
  Schema.decodeEffect(AreaPurpose)(input.trim()).pipe(
    Effect.mapError(() => new RepoError.InvalidAreaPurpose()),
  );

/**
 * Whether a package is published to npm (`public`) or used only inside the
 * Repo (`private`).
 *
 * @internal
 */
export const Visibility = Schema.Literals(["public", "private"]);
/**
 * Whether a package is published to npm (`public`) or used only inside the
 * Repo (`private`).
 *
 * @internal
 */
export type Visibility = typeof Visibility.Type;

/**
 * A package as a command offers it to pick: by the name naming it gives back,
 * with where it is beside it.
 *
 * @internal
 */
export interface ListedPackage {
  /** What naming it gives back: its `package.json` name, or its folder without one. */
  readonly packageName: string;
  /** Its directory, absolute; none for a dependency on a name no package has. */
  readonly packagePath: string | undefined;
}

/**
 * A package as errors and prompts show it: `<name> (<path from the root>)`,
 * or its name alone when no package has it.
 *
 * @internal
 */
export const showListed = (options: {
  /** The platform's path service. */
  readonly path: Pick<Path.Path, "relative" | "sep">;
  /** The Repo's root, absolute. */
  readonly root: string;
  /** The package to show. */
  readonly listed: ListedPackage;
}) => {
  const { path, root, listed } = options;
  if (listed.packagePath === undefined) {
    return listed.packageName;
  }
  const relative = path.relative(root, listed.packagePath).split(path.sep).join("/");
  return `${listed.packageName} (${relative})`;
};
