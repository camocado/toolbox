/**
 * The names a person gives a command: package names, scopes and visibility, and
 * an area's name and purpose, and decoding them from what was typed.
 */
import * as Effect from "effect/Effect";
import type * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as RepoError from "./repoError.ts";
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
    Effect.mapError(() => RepoError.InvalidName.make({ input })),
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
    Effect.mapError(() => RepoError.InvalidName.make({ input })),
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
  const invalidName = () => RepoError.InvalidName.make({ input });
  const decodeName = (name: string) =>
    Schema.decodeEffect(PackageName)(name).pipe(Effect.mapError(invalidName));
  if (!trimmed.startsWith("@")) {
    return Effect.map(decodeName(trimmed), (name) => ({ scope: undefined, name }));
  }
  const [scope = trimmed, ...rest] = trimmed.split("/");
  return Effect.all(
    {
      scope: Schema.decodeEffect(Settings.Scope)(scope).pipe(
        Effect.mapError(() => RepoError.InvalidScope.make({ input: scope })),
      ),
      name: decodeName(rest.join("/")),
    },
    { concurrency: 1 },
  );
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
  ).pipe(Effect.mapError(() => RepoError.InvalidScope.make({ input })));
};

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
    Effect.mapError(() => RepoError.InvalidAreaName.make({ input })),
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
    Effect.mapError(() => RepoError.InvalidAreaPurpose.make()),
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
 * The kinds of package `pkg add` makes.
 *
 * @internal
 */
export const NewKind = Schema.Literals(["library", "cli"]);
/**
 * The kinds of package `pkg add` makes.
 *
 * @internal
 */
export type NewKind = typeof NewKind.Type;

/**
 * A package as a command offers it to pick: by the name naming it gives back,
 * with what is shown beside it.
 *
 * @internal
 */
export interface ListedPackage {
  /** What naming it gives back: its `package.json` name, or its folder without one. */
  readonly packageName: string;
  /** Its directory, absolute; none for a dependency on a name no package has. */
  readonly packagePath: string | undefined;
  /** Whether it is public, for a command whose choice turns on it. */
  readonly visibility?: Visibility;
}

/** A listed package, and what its path is shown from. */
interface ShowOptions {
  /** The platform's path service. */
  readonly path: Pick<Path.Path, "relative" | "sep">;
  /** The Repo's root, absolute. */
  readonly root: string;
  /** The package to show. */
  readonly listed: ListedPackage;
}

/** Where `listed` is, from the root; none when no package has its name. */
const relativePath = ({ path, root, listed }: ShowOptions) =>
  listed.packagePath === undefined
    ? undefined
    : path.relative(root, listed.packagePath).split(path.sep).join("/");

/**
 * What a prompt shows beside a package's name: its visibility when `listed`
 * gives it, then its path from the root. None when no package has the name.
 *
 * @internal
 */
export const describeListed = (options: ShowOptions) => {
  const relative = relativePath(options);
  const { visibility } = options.listed;
  return relative === undefined || visibility === undefined
    ? relative
    : `${visibility}, ${relative}`;
};

/**
 * A package as errors show it: `<name> (<path from the root>)`, or its name
 * alone when no package has it.
 *
 * @internal
 */
export const showListed = (options: ShowOptions) => {
  const { packageName } = options.listed;
  const relative = relativePath(options);
  return relative === undefined ? packageName : `${packageName} (${relative})`;
};
