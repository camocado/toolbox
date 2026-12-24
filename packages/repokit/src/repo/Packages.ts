/**
 * The packages `rk` works on: which it manages, which are apps, what kind each
 * is, and finding one by its name.
 */
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import { isObject } from "./internal/json.ts";
import * as Members from "./Members.ts";
import * as Model from "./Model.ts";
import * as RepoError from "./RepoError.ts";
import * as Settings from "./Settings.ts";
import * as Workspaces from "./Workspaces.ts";

/**
 * The Repo's members at one point of the run, and what their paths are read with.
 */
export interface Current {
  /** The Repo's root, absolute. */
  readonly root: string;
  /** Every package, and the root. */
  readonly members: ReadonlyArray<Members.Member>;
  /** The platform's path service. */
  readonly path: Path.Path;
}

/**
 * The Repo's members as the run has left them now.
 */
export const current = Effect.gen(function* () {
  const { root, all } = yield* Members.Members;
  return { root, members: yield* all, path: yield* Path.Path } satisfies Current;
});

/**
 * Every package, wherever it is: never the root itself.
 */
export const everywhere = ({ members }: Pick<Current, "members">): ReadonlyArray<Members.Member> =>
  members.filter(({ kind }) => kind === "package");

/**
 * The packages a command may change, those under `packages/`, and how an
 * error says where they are: never the root itself.
 */
export const managed = (repo: Pick<Current, "members" | "root" | "path">) => ({
  among: everywhere(repo).filter(({ dir }) =>
    Workspaces.isUnderManaged({ root: repo.root, dir, path: repo.path }),
  ),
  where: Workspaces.WHERE,
});

/**
 * Whether a member is an app, a package under `apps/`: it is deployed, and
 * nothing may depend on it.
 */
export const isApp = (
  options: Pick<Current, "root" | "path"> & { readonly member: Members.Member },
) =>
  options.member.kind === "package" &&
  Workspaces.isUnderApps({ root: options.root, dir: options.member.dir, path: options.path });

/**
 * The packages whose dependencies a command may change, the managed ones and
 * the apps, and how an error says where they are.
 */
export const dependencyTargets = (repo: Pick<Current, "members" | "root" | "path">) => ({
  among: [
    ...managed(repo).among,
    ...everywhere(repo).filter((member) => isApp({ ...repo, member })),
  ],
  where: Workspaces.WHERE_WITH_APPS,
});

/**
 * A member's `package.json`, joined with the platform's `path` service.
 */
export const manifestPath = (options: {
  readonly path: Path.Path;
  readonly member: Members.Member;
}) => options.path.join(options.member.dir, "package.json");

/**
 * Checks whether a member's manifest marks it `private`.
 */
export const isPrivate = (member: Members.Member) => member.manifest.private === true;

/** The `exports` entry every package carries, which imports nothing but its manifest. */
const MANIFEST_EXPORT = "./package.json";

/**
 * What a package is: a CLI is only run, never imported, and a Library is only
 * imported.
 */
export type Kind = "cli" | "library";

/**
 * A member's kind, from its manifest and never a setting: a CLI has a `bin`
 * and only `./package.json` in its `exports`, and anything else is a Library.
 * `no-extraneous-dependencies` in `@camocado/oxlint` tells them apart alike.
 */
export const kindOf = ({ json }: Pick<Members.Member, "json">): Kind => {
  const exports = json["exports"];
  return json["bin"] !== undefined &&
    isObject(exports) &&
    Object.keys(exports).join() === MANIFEST_EXPORT
    ? "cli"
    : "library";
};

/** Whether a member is published to npm: never an app, even one not yet marked private. */
export const isPublic = (
  options: Pick<Current, "root" | "path"> & { readonly member: Members.Member },
) => !isPrivate(options.member) && !isApp(options);

/**
 * Whether a member is a public CLI, whose bundle holds every package it
 * depends on, private ones included.
 */
export const isPublicCli = (options: Parameters<typeof isPublic>[0]) =>
  isPublic(options) && kindOf(options.member) === "cli";

/**
 * The entries of a member's `exports` beside `./package.json`, blocked ones
 * included: `.` for one that is a lone target or conditions, which Node reads
 * as `.` alone. Empty with no `exports`.
 */
export const otherExports = ({ json }: Pick<Members.Member, "json">): ReadonlyArray<string> => {
  const exports = json["exports"];
  if (exports === undefined) return [];
  if (!isObject(exports) || !Object.keys(exports).some((key) => key.startsWith("."))) return ["."];
  return Object.keys(exports).filter((key) => key !== MANIFEST_EXPORT);
};

/**
 * A package name split into its scope, if it has one, and the rest.
 */
export const splitName = (
  name: string,
): { readonly scope: string | undefined; readonly unscoped: string } => {
  const [own = "", ...rest] = name.split("/");
  return own.startsWith("@") && rest.length > 0
    ? { scope: own, unscoped: rest.join("/") }
    : { scope: undefined, unscoped: name };
};

/** A package's full name, in a scope. */
export type ScopedName = `@${string}/${string}`;

/** Whether a package's name has a scope. */
export const isScoped = (name: string): name is ScopedName => splitName(name).scope !== undefined;

/**
 * A new package's full name, in the scope its visibility gives it. Fails with
 * `RepoError.OutsideScope` for one given in another, which `pkg check` would
 * report.
 */
export const fullName = (options: {
  readonly name: Model.NewPackageName;
  readonly visibility: Model.Visibility;
  readonly settings: Settings.Settings;
}): Effect.Effect<string, RepoError.OutsideScope> => {
  const { name, visibility, settings } = options;
  const scope = settings[Settings.SCOPE_SETTING[visibility]];
  return name.scope === undefined || name.scope === scope
    ? Effect.succeed(`${scope}/${name.name}`)
    : Effect.fail(
        RepoError.OutsideScope.make({ given: name.scope, scope, unscoped: name.name, visibility }),
      );
};

/**
 * The names a member's `bin` runs as: its keys, or for a lone path the
 * package's unscoped name, which npm gives it, or the path when it has none.
 */
export const binNames = (
  member: Pick<Members.Member, "json" | "manifest">,
): ReadonlyArray<string> => {
  const bin = member.json["bin"];
  if (isObject(bin)) return Object.keys(bin);
  const name = member.manifest.name;
  return [name === undefined ? String(bin) : splitName(name).unscoped];
};

/**
 * The scope a Repo's packages already use, for each visibility; none when no
 * package has one.
 */
export interface ScopesInUse {
  /** The one most private packages `scopesInUse` counts are named in. */
  readonly private: Option.Option<Settings.Scope>;
  /** The one most public packages `scopesInUse` counts are named in. */
  readonly public: Option.Option<Settings.Scope>;
}

/** The scope most of `members` are named in: the first by name, of those used equally. */
const commonestScope = (members: ReadonlyArray<Members.Member>): Option.Option<Settings.Scope> => {
  const scopes = members
    .flatMap(({ manifest: { name } }) =>
      name !== undefined && name.includes("/") ? name.split("/", 1) : [],
    )
    .filter(Schema.is(Settings.Scope));
  const counts = Map.groupBy(scopes.sort(), (scope) => scope);
  // The sort is stable, so equal counts stay in name order.
  const [first] = [...counts].sort(([, a], [, b]) => b.length - a.length);
  return Option.fromUndefinedOr(first?.[0]);
};

/**
 * The scopes the Repo's packages already use: those of the managed ones, which
 * `pkg check` holds to a scope, or when they have none, of any other. Never the
 * root's.
 */
export const scopesInUse = Effect.map(current, (repo): ScopesInUse => {
  const commonest = (picks: (member: Members.Member) => boolean) =>
    Option.orElse(commonestScope(managed(repo).among.filter(picks)), () =>
      commonestScope(everywhere(repo).filter(picks)),
    );
  return {
    private: commonest(isPrivate),
    public: commonest((member) => !isPrivate(member)),
  };
});

/** The packages `among` picks, each with a name, sorted by it. */
const packagesIn = Effect.fnUntraced(function* (options: {
  readonly among: (repo: Current) => ReadonlyArray<Members.Member>;
  /** Tells each one's visibility, for a list that gives it. */
  readonly visibilityOf?: (member: Members.Member) => Model.Visibility;
}) {
  const { among, visibilityOf } = options;
  const repo = yield* current;
  return among(repo)
    .flatMap((member) => {
      const one = listed({ path: repo.path, member });
      if (one === undefined) return [];
      return [visibilityOf === undefined ? one : { ...one, visibility: visibilityOf(member) }];
    })
    .sort((a, b) => a.packageName.localeCompare(b.packageName));
});

/**
 * The managed packages that `pkg make-public` may convert, sorted by name.
 */
export const privatePackages = packagesIn({
  among: (repo) => managed(repo).among.filter(isPrivate),
});

/**
 * Every managed package with a name, sorted by it, and whether it is public:
 * what `pkg rm` may delete.
 */
export const managedPackages = packagesIn({
  among: (repo) => managed(repo).among,
  visibilityOf: (member) => (isPrivate(member) ? "private" : "public"),
});

/**
 * Every managed package and app with a name, sorted by it: what `dep add` and
 * `dep rm` may change.
 */
export const targetPackages = packagesIn({ among: (repo) => dependencyTargets(repo).among });

/**
 * A package found by its `package.json` name, with its folder.
 */
export interface Found {
  /** The package found. */
  readonly member: Members.Member;
  /** Its directory's name. */
  readonly folder: string;
}

/**
 * A member as a person picks it, by its `package.json` name; none for a
 * member without one, which can't be named.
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
 * folders: a name stays put when a folder moves, and should be unique in the
 * Repo, which `pkg check` reports when it isn't.
 */
export const find = (
  options: Pick<Current, "root" | "path"> & {
    /** The packages to look in. */
    readonly among: ReadonlyArray<Members.Member>;
    /** Whether an error suggests a package: every one of `among` when left out. */
    readonly isAvailable?: (member: Members.Member) => boolean;
    /** How errors name where `among` are, such as `packages/*`. */
    readonly where: string;
    readonly input: string;
  },
): Effect.Effect<Found, RepoError.UnknownPackage> => {
  const { root, path, among, input, isAvailable = () => true } = options;
  const found = among.find(({ manifest }) => manifest.name === input);
  return found !== undefined
    ? Effect.succeed({ member: found, folder: path.basename(found.dir) })
    : Effect.fail(
        RepoError.UnknownPackage.make({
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
