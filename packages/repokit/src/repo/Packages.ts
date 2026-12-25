/**
 * The packages `rk` works on: which it manages, which are apps, what kind each
 * is, and finding one by its name.
 */
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as PackageJson from "@camocado/clikit/repo/PackageJson";
import * as Members from "./Members.ts";
import * as Model from "./Model.ts";
import * as RepoError from "./RepoError.ts";
import * as Settings from "./Settings.ts";
import * as Workspaces from "./Workspaces.ts";

/**
 * The Repo's members at one point of the run.
 */
export interface Current {
  /** The Repo's root, absolute. */
  readonly root: string;
  /** Every package, and the root. */
  readonly members: ReadonlyArray<Members.Member>;
}

/**
 * The Repo's members as the run has left them now.
 */
export const current = Effect.gen(function* () {
  const { root, all } = yield* Members.Members;
  return { root, members: yield* all } satisfies Current;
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
export const managed = (repo: Pick<Current, "members">) => ({
  among: everywhere(repo).filter(({ dir }) => Workspaces.isUnderManaged(dir.relative)),
  where: Workspaces.WHERE,
});

/**
 * Whether a member is an app, a package under `apps/`: it is deployed, and
 * nothing may depend on it.
 */
export const isApp = ({ kind, dir }: Members.Member) =>
  kind === "package" && Workspaces.isUnderApps(dir.relative);

/**
 * The packages whose dependencies a command may change, the managed ones and
 * the apps, and how an error says where they are.
 */
export const dependencyTargets = (repo: Pick<Current, "members">) => ({
  among: [...managed(repo).among, ...everywhere(repo).filter(isApp)],
  where: Workspaces.WHERE_WITH_APPS,
});

/**
 * A member's `package.json`, absolute.
 */
export const manifestPath = ({ dir }: Pick<Members.Member, "dir">) =>
  Effect.map(Path.Path, (path) => path.join(dir.absolute, "package.json"));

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
export const kindOf = ({ manifest }: Pick<Members.Member, "manifest">): Kind =>
  manifest.bin !== undefined && PackageJson.entryPoints(manifest).join() === MANIFEST_EXPORT
    ? "cli"
    : "library";

/** Whether a member is published to npm: never an app, even one not yet marked private. */
export const isPublic = (member: Members.Member) => !isPrivate(member) && !isApp(member);

/**
 * Whether a member is a public CLI, whose bundle holds every package it
 * depends on, private ones included.
 */
export const isPublicCli = (member: Members.Member) => isPublic(member) && kindOf(member) === "cli";

/** A member's entry points beside `./package.json`, blocked ones included. */
export const otherEntryPoints = ({
  manifest,
}: Pick<Members.Member, "manifest">): ReadonlyArray<string> =>
  PackageJson.entryPoints(manifest).filter((entryPoint) => entryPoint !== MANIFEST_EXPORT);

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
  const scope = Settings.scopeFor({ settings, visibility });
  return name.scope === undefined || name.scope === scope
    ? Effect.succeed(`${scope}/${name.name}`)
    : Effect.fail(
        RepoError.OutsideScope.make({ given: name.scope, scope, unscoped: name.name, visibility }),
      );
};

/**
 * The names a member's `bin` runs as, or its path for a lone file in a package
 * with no name, which npm gives none.
 */
export const binNamesOrPath = ({
  manifest,
}: Pick<Members.Member, "manifest">): ReadonlyArray<string> =>
  manifest.name === undefined && typeof manifest.bin === "string"
    ? [manifest.bin]
    : PackageJson.binNames(manifest);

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
    .flatMap(({ manifest: { name = "" } }) => Option.toArray(PackageJson.splitName(name).scope))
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
    .flatMap((member) =>
      Option.toArray(listed(member)).map((one) =>
        visibilityOf === undefined ? one : { ...one, visibility: visibilityOf(member) },
      ),
    )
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
 * A member as a person picks it, by its `package.json` name; none for a
 * member without one, which can't be named.
 */
export const listed = ({ manifest, dir }: Members.Member): Option.Option<Model.ListedPackage> =>
  Option.map(Option.fromUndefinedOr(manifest.name), (packageName) => ({ packageName, dir }));

/**
 * The package of `among` whose `package.json` name is `input`. Fails with
 * `UnknownPackage` when none is, listing those `isAvailable` keeps. Names, not
 * folders: a name stays put when a folder moves, and should be unique in the
 * Repo, which `pkg check` reports when it isn't.
 */
export const find = (options: {
  /** The packages to look in. */
  readonly among: ReadonlyArray<Members.Member>;
  /** Whether an error suggests a package: every one of `among` when left out. */
  readonly isAvailable?: (member: Members.Member) => boolean;
  /** How errors name where `among` are, such as `packages/*`. */
  readonly where: string;
  readonly input: string;
}): Effect.Effect<Members.Member, RepoError.UnknownPackage> => {
  const { among, input, isAvailable = () => true } = options;
  const found = among.find(({ manifest }) => manifest.name === input);
  return found !== undefined
    ? Effect.succeed(found)
    : Effect.fail(
        RepoError.UnknownPackage.make({
          packageName: input,
          where: options.where,
          available: among
            .filter(isAvailable)
            .flatMap((member) => Option.toArray(listed(member)).map(Model.showListed))
            .sort(),
        }),
      );
};
