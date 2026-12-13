import { Effect, Option, Path, Schema } from "effect";
import * as Members from "./Members.ts";
import * as Model from "./Model.ts";
import * as RepoError from "./RepoError.ts";
import * as Settings from "./Settings.ts";

/**
 * The directory under the root that packages live in.
 *
 * @internal
 */
export const PACKAGES_DIR = "packages";

/**
 * The directory under the root that apps live in.
 *
 * @internal
 */
export const APPS_DIR = "apps";

/**
 * The Repo's members at one point of the run, and what their paths are read with.
 *
 * @internal
 */
export interface Current {
  readonly root: string;
  readonly members: ReadonlyArray<Members.Member>;
  readonly path: Path.Path;
}

/**
 * The Repo's members as the run has left them now.
 *
 * @internal
 */
export const current = Effect.gen(function* () {
  const { root, all } = yield* Members.Members;
  return { root, members: yield* all, path: yield* Path.Path } satisfies Current;
});

/**
 * Every package, wherever it is: never the root itself or a template.
 *
 * @internal
 */
export const everywhere = ({ members }: Pick<Current, "members">): ReadonlyArray<Members.Member> =>
  members.filter(({ kind }) => kind === "package");

/**
 * The packages directly inside one of `dirs`, which are directories under the
 * root: never the root itself, a template, or a package nested deeper.
 *
 * @internal
 */
export const inDirs = (
  options: Current & { readonly dirs: ReadonlyArray<string> },
): ReadonlyArray<Members.Member> => {
  const { root, path } = options;
  const parents = options.dirs.map((dir) => path.join(root, dir));
  return everywhere(options).filter((member) => parents.includes(path.dirname(member.dir)));
};

/**
 * A member's `package.json`, joined with the platform's `path` service.
 *
 * @internal
 */
export const manifestPath = (options: {
  readonly path: Path.Path;
  readonly member: Members.Member;
}) => options.path.join(options.member.dir, "package.json");

/**
 * Checks whether a member's manifest marks it `private`.
 *
 * @internal
 */
export const isPrivate = (member: Members.Member) => member.manifest.private === true;

/**
 * The scope most of a Repo's packages are named in, for each visibility; none
 * when no package has one.
 *
 * @internal
 */
export interface ScopesInUse {
  /** The scope most private packages are named in. */
  readonly private: Option.Option<Settings.Scope>;
  /** The scope most public packages are named in. */
  readonly public: Option.Option<Settings.Scope>;
}

/** The scope most of `members` are named in: the first by name, of those used equally. */
const commonestScope = (members: ReadonlyArray<Members.Member>): Option.Option<Settings.Scope> => {
  const scopes = members
    .flatMap(({ manifest: { name } }) => (name?.includes("/") ? name.split("/", 1) : []))
    .filter(Schema.is(Settings.Scope));
  const counts = Map.groupBy(scopes.sort(), (scope) => scope);
  // The sort is stable, so equal counts stay in name order.
  const [first] = [...counts].sort(([, a], [, b]) => b.length - a.length);
  return Option.fromUndefinedOr(first?.[0]);
};

/**
 * The scopes the Repo's packages already use, wherever they are: never the
 * root's or a template's.
 *
 * @internal
 */
export const scopesInUse = Effect.map(current, (repo): ScopesInUse => {
  const packages = everywhere(repo);
  return {
    private: commonestScope(packages.filter(isPrivate)),
    public: commonestScope(packages.filter((member) => !isPrivate(member))),
  };
});

const packagesWhere = Effect.fnUntraced(function* (keep: (member: Members.Member) => boolean) {
  const repo = yield* current;
  return inDirs({ ...repo, dirs: [PACKAGES_DIR] })
    .filter(keep)
    .flatMap((member) => {
      const one = listed({ path: repo.path, member });
      return one === undefined ? [] : [one];
    })
    .sort((a, b) => a.packageName.localeCompare(b.packageName));
});

/**
 * The `packages/<name>` members that `pkg make-public` may convert, sorted by
 * name.
 *
 * @internal
 */
export const privatePackages = packagesWhere(isPrivate);

/**
 * The `packages/<name>` members that `pkg rm` may delete, sorted by name:
 * every one.
 *
 * @internal
 */
export const removablePackages = packagesWhere(() => true);

/**
 * A package found by its `package.json` name, with its folder.
 *
 * @internal
 */
export interface Found {
  readonly member: Members.Member;
  /** Its directory's name. */
  readonly folder: string;
}

/**
 * A member as a person picks it, by its `package.json` name; none for a
 * member without one, which can't be named.
 *
 * @internal
 */
export const listed = (options: {
  readonly path: Path.Path;
  readonly member: Members.Member;
}): Model.ListedPackage | undefined =>
  options.member.manifest.name === undefined
    ? undefined
    : { packageName: options.member.manifest.name, packagePath: options.member.dir };

/**
 * The package of `among` whose `package.json` name is `input`. Fails with
 * `UnknownPackage` when none is, listing those `isAvailable` keeps. Names, not
 * folders: a name is unique in the Repo and stays put when a folder moves.
 *
 * @internal
 */
export const find = (
  options: Pick<Current, "root" | "path"> & {
    /** The packages to look in. */
    readonly among: ReadonlyArray<Members.Member>;
    /** Whether an error suggests a package: every one of `among` when left out. */
    readonly isAvailable?: (member: Members.Member) => boolean;
    /** How errors name where `among` are, such as `packages/`. */
    readonly where: string;
    readonly input: string;
  },
): Effect.Effect<Found, RepoError.UnknownPackage> => {
  const { root, path, among, input, isAvailable = () => true } = options;
  const found = among.find(({ manifest }) => manifest.name === input);
  return found !== undefined
    ? Effect.succeed({ member: found, folder: path.basename(found.dir) })
    : Effect.fail(
        new RepoError.UnknownPackage({
          packageName: input,
          where: options.where,
          available: among
            .filter(isAvailable)
            .flatMap((member) => {
              const one = listed({ path, member });
              return one === undefined ? [] : [Model.showListed({ path, root, listed: one })];
            })
            .sort(),
        }),
      );
};
