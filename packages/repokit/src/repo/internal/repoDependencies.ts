/**
 * Repo dependencies: one package of a Repo depending on another of the same
 * Repo through the `workspace:` protocol. Which packages may be named on each
 * side, the entries a manifest lists, editing them, and the cycles builds
 * can't follow.
 */
import * as Effect from "effect/Effect";
import * as Graph from "effect/Graph";
import * as Option from "effect/Option";
import * as DependencyGraph from "@camocado/clikit/repo/DependencyGraph";
import * as PackageJson from "@camocado/clikit/repo/PackageJson";
import type * as Members from "../Members.ts";
import type * as Model from "../Model.ts";
import * as Dependencies from "./dependencies.ts";
import * as Packages from "../Packages.ts";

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

/** Whether other packages may depend on a member: one with something to use, and never an app. */
const canBeDependency = (
  options: Pick<Packages.Current, "root" | "path"> & { readonly member: Members.Member },
) => isUsable(options.member) && !Packages.isApp(options);

/**
 * One side of a Repo dependency: `target`, a managed package or an app, or
 * `dependency`, a package in any folder, an app included, so `dep add` can say
 * why it refuses one.
 */
type Side = "target" | "dependency";

/** The packages that can be named on `side`, where they are, and which of them an error suggests. */
const namedOn = (options: Packages.Current & { readonly side: Side }) =>
  options.side === "target"
    ? { ...Packages.dependencyTargets(options), isAvailable: () => true }
    : {
        among: Packages.everywhere(options),
        where: "the Repo",
        isAvailable: (member: Members.Member) => canBeDependency({ ...options, member }),
      };

/**
 * The packages with a name, sorted by it, in any folder, apps included: never
 * the root.
 *
 * @internal
 */
export const candidates = (repo: Packages.Current): ReadonlyArray<Candidate> =>
  Packages.everywhere(repo)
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
  const { name } = options;
  const { member } = yield* Packages.find({
    ...options,
    ...namedOn(options),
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
        Graph.getNode(graph, index)
          .pipe(Option.toArray)
          .flatMap(({ manifest }) => manifest.name ?? []),
      ),
    ]),
    Option.getOrUndefined,
  );
};

/**
 * Whether a member is a public CLI, whose bundle holds every package it
 * depends on, private ones included.
 *
 * @internal
 */
export const isPublicCli = (
  options: Pick<Packages.Current, "root" | "path"> & { readonly member: Members.Member },
) =>
  !Packages.isPrivate(options.member) &&
  !Packages.isApp(options) &&
  Packages.kindOf(options.member) === "cli";

/**
 * The field a Repo dependency of a member goes in when none is asked for:
 * `devDependencies` for a public CLI, which syncing leaves no `dependencies`,
 * and `dependencies` for any other package.
 *
 * @internal
 */
export const defaultFieldOf = (options: Parameters<typeof isPublicCli>[0]) =>
  isPublicCli(options) ? "devDependencies" : "dependencies";

/**
 * What `dep add` offers as the dependency of `target` in `field`, or in the
 * target's own default field: every package with `exports` or `bin` but an app,
 * the target and those already in that field. Those it would refuse for what the target is, such as a private
 * one for a public target, stay, so the refusal can say why.
 *
 * @internal
 */
export const addChoices = Effect.fnUntraced(function* (options: {
  readonly target: string;
  readonly field: PackageJson.DependencyField | undefined;
}) {
  const repo = yield* Packages.current;
  const target = yield* find({ ...repo, side: "target", name: options.target });
  const field = options.field ?? defaultFieldOf({ ...repo, member: target.member });
  const listed = target.member.manifest[field] ?? {};
  return candidates(repo)
    .filter(
      ({ member, name }) =>
        canBeDependency({ ...repo, member }) && name !== target.name && !(name in listed),
    )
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
  const packages = candidates(repo);
  return [...new Set(names)].sort().map((name): Model.ListedPackage => ({
    packageName: name,
    packagePath: packages.find((candidate) => candidate.name === name)?.member.dir,
  }));
});
