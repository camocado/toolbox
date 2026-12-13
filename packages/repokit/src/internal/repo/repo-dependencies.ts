/**
 * Repo dependencies: one package of a Repo depending on another of the same
 * Repo through the `workspace:` protocol. Which packages may be named on each
 * side, the entries a manifest lists, editing them, and the cycles builds
 * can't follow.
 */
import { Effect, Graph, Option } from "effect";
import * as DependencyGraph from "@camocado/clikit-repo/DependencyGraph";
import * as PackageJson from "@camocado/clikit-repo/PackageJson";
import type * as Members from "./Members.ts";
import type * as Model from "./Model.ts";
import * as Dependencies from "./dependencies.ts";
import * as Packages from "./packages.ts";

/**
 * The specifier a Repo dependency is written with in each field: exact
 * (`workspace:*`, published as the version itself), since every public
 * package releases on one version; but a range for a peer (`workspace:^`,
 * published as `^<version>`), since the consumer's copy is the one shared.
 *
 * @internal
 */
export const specifierFor = (field: PackageJson.DependencyField) =>
  field === "peerDependencies" ? "workspace:^" : "workspace:*";

/**
 * A package that can be named on one side of a Repo dependency, with its name.
 *
 * @internal
 */
export interface Candidate {
  readonly member: Members.Member;
  readonly name: string;
}

/**
 * Whether a package gives others something to import or run: without `exports`
 * or `bin`, a dependency on it is no use.
 *
 * @internal
 */
export const isUsable = ({ json }: Members.Member) => "exports" in json || "bin" in json;

/**
 * The two sides of a Repo dependency: the packages that can be named on each,
 * and which of them an error suggests.
 *
 * @internal
 */
export const SIDES = {
  /** A package in `apps/` or `packages/`. */
  target: {
    among: (repo: Packages.Current) =>
      Packages.inDirs({ ...repo, dirs: [Packages.APPS_DIR, Packages.PACKAGES_DIR] }),
    where: "apps/ or packages/",
    isAvailable: () => true,
  },
  /** A package in any folder; only a usable one can be the dependency. */
  dependency: { among: Packages.everywhere, where: "the Repo", isAvailable: isUsable },
};

/** One side of a Repo dependency. */
type Side = keyof typeof SIDES;

/**
 * The packages that can be named on `side`, sorted by name: the named members
 * among its packages, never a template or the root.
 *
 * @internal
 */
export const candidates = (
  options: Packages.Current & { readonly side: Side },
): ReadonlyArray<Candidate> =>
  SIDES[options.side]
    .among(options)
    .flatMap((member) => {
      const name = member.manifest.name;
      return name === undefined ? [] : [{ member, name }];
    })
    .sort((a, b) => a.name.localeCompare(b.name));

/**
 * The package on `side` whose `package.json` name is `name`. Fails as
 * `Packages.find` does.
 *
 * @internal
 */
export const find = Effect.fnUntraced(function* (
  options: Packages.Current & { readonly side: Side; readonly name: string },
) {
  const { side, name } = options;
  const { among, where, isAvailable } = SIDES[side];
  const { member } = yield* Packages.find({
    ...options,
    among: among(options),
    where,
    isAvailable,
    input: name,
  });
  return { member, name } satisfies Candidate;
});

/**
 * Every entry a manifest lists for `name`, in field order.
 *
 * @internal
 */
export const entriesFor = (options: {
  readonly manifest: PackageJson.PackageJson;
  readonly name: string;
}) => PackageJson.dependencies(options.manifest).filter(({ name }) => name === options.name);

/**
 * The cycle that a new Repo dependency from `target` on `dependency` would
 * close through the fields builds follow, as names from `target` back to it,
 * or `undefined` when there is none.
 *
 * @internal
 */
export const cycleThrough = (options: {
  readonly members: ReadonlyArray<Members.Member>;
  readonly target: string;
  readonly dependency: string;
}): ReadonlyArray<string> | undefined => {
  const { members, target, dependency } = options;
  const graph = DependencyGraph.make(members, {
    // Only what resolves in the Repo: a version from npm leads out of it.
    where: ({ field, specifier }) =>
      Dependencies.BUILD_DEPENDENCY_FIELDS.includes(field) &&
      Dependencies.isRepoSpecifier(specifier),
  });
  const indexOf = (name: string) => Graph.findNode(graph, ({ manifest }) => manifest.name === name);
  // The shortest way back from the dependency, so the cycle reported is a shortest one.
  return Option.all([indexOf(dependency), indexOf(target)]).pipe(
    Option.flatMap(([from, to]) =>
      Graph.dijkstra(graph, { source: from, target: to, cost: () => 1 }),
    ),
    Option.map(({ path }) => [
      target,
      ...path.flatMap((index) =>
        Option.toArray(Graph.getNode(graph, index)).flatMap(({ manifest }) => manifest.name ?? []),
      ),
    ]),
    Option.getOrUndefined,
  );
};

/**
 * What `dep add` offers as the dependency of `target` in `field`: every
 * package with `exports` or `bin` but the target and those already in that
 * field. Those it would refuse for what the target is, such as a private one
 * for a public target, stay, so the refusal can say why.
 *
 * @internal
 */
export const addChoices = Effect.fnUntraced(function* (options: {
  readonly target: string;
  readonly field: PackageJson.DependencyField;
}) {
  const { field } = options;
  const repo = yield* Packages.current;
  const target = yield* find({ ...repo, side: "target", name: options.target });
  const listed = target.member.manifest[field] ?? {};
  return candidates({ ...repo, side: "dependency" })
    .filter(({ member, name }) => isUsable(member) && name !== target.name && !(name in listed))
    .map(({ member, name }): Model.ListedPackage => ({
      packageName: name,
      packagePath: member.dir,
    }));
});

/**
 * What `dep rm` offers to remove from `target`: its Repo dependencies, in any
 * field, sorted, each with the package it names when there is one.
 *
 * @internal
 */
export const removeChoices = Effect.fnUntraced(function* (options: { readonly target: string }) {
  const repo = yield* Packages.current;
  const target = yield* find({ ...repo, side: "target", name: options.target });
  const names = Dependencies.workspaceEntries(target.member.manifest).map(({ name }) => name);
  const packages = candidates({ ...repo, side: "dependency" });
  return [...new Set(names)].sort().map((name): Model.ListedPackage => ({
    packageName: name,
    packagePath: packages.find((candidate) => candidate.name === name)?.member.dir,
  }));
});
