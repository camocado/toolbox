/**
 * Repo dependencies: one package of a Repo depending on another of the same
 * Repo through the `workspace:` protocol. Which packages may be named on each
 * side, the entries a manifest lists, editing them, and the cycles builds
 * can't follow.
 */
import * as Effect from "effect/Effect";
import * as Graph from "effect/Graph";
import * as Option from "effect/Option";
import * as Findings from "@camocado/clikit/Findings";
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

/** The packages, with an edge for each dependency `vp run -r build` orders them by. */
const buildOrder = (members: ReadonlyArray<Members.Member>) =>
  DependencyGraph.make(members, {
    // Only what resolves in the Repo: a version from npm leads out of it.
    where: ({ field, specifier }) =>
      Dependencies.BUILD_ORDER_FIELDS.includes(field) && Dependencies.isRepoSpecifier(specifier),
  });

type BuildOrder = ReturnType<typeof buildOrder>;

/** The shortest way from one package to another, both included, if there is one. */
const shortestPath = (
  graph: BuildOrder,
  ends: { readonly from: Graph.NodeIndex; readonly to: Graph.NodeIndex },
) =>
  Graph.dijkstra(graph, { source: ends.from, target: ends.to, cost: () => 1 }).pipe(
    Option.map(({ path }) => path),
  );

const membersAt = (graph: BuildOrder, path: ReadonlyArray<Graph.NodeIndex>) =>
  path.flatMap((index) => Graph.getNode(graph, index).pipe(Option.toArray));

const namesOf = (members: ReadonlyArray<Members.Member>) =>
  members.flatMap(({ manifest }) => manifest.name ?? []);

/**
 * The cycle that a new Repo dependency from `target` on `dependency` would
 * close through the fields `vp run -r build` orders packages by, as names from
 * `target` back to it, or `undefined` when there is none.
 *
 * @internal
 */
export const cycleThrough = (options: {
  readonly members: ReadonlyArray<Members.Member>;
  readonly target: string;
  readonly dependency: string;
}): ReadonlyArray<string> | undefined => {
  const { members, target, dependency } = options;
  const graph = buildOrder(members);
  const indexOf = (name: string) => Graph.findNode(graph, ({ manifest }) => manifest.name === name);
  // The shortest way back from the dependency, so the cycle reported is a shortest one.
  return Option.all([indexOf(dependency), indexOf(target)]).pipe(
    Option.flatMap(([from, to]) => shortestPath(graph, { from, to })),
    Option.map((path) => [target, ...namesOf(membersAt(graph, path))]),
    Option.getOrUndefined,
  );
};

/**
 * A shortest cycle through the first package of each group that all depend on
 * each other, as that package and the names from it back to it.
 */
const cyclesIn = (graph: BuildOrder) =>
  Graph.stronglyConnectedComponents(graph)
    .filter((group) => group.length > 1)
    .flatMap((group) => {
      const start = Math.min(...group);
      const [shortest = []] = Graph.successors(graph, start)
        // `vp` ignores a package that lists itself.
        .filter((next) => next !== start)
        .flatMap((from) => shortestPath(graph, { from, to: start }).pipe(Option.toArray))
        .sort((a, b) => a.length - b.length);
      return membersAt(graph, [start]).map((member) => ({
        member,
        names: namesOf(membersAt(graph, [start, ...shortest])),
      }));
    });

/**
 * Reports the cycles that stop `vp run -r build`: one for each group of
 * packages that all depend on each other, at the first of them. Which
 * dependency to drop is a person's to decide.
 *
 * **Details**
 *
 * It reports one whose packages have no `build` script too, since the first to
 * gain one would stop every build. A package that lists itself is no cycle, nor
 * is one through an app, since the dependency on the app is a Finding already.
 *
 * @internal
 */
export const checkCycles = Effect.fnUntraced(function* (repo: Packages.Current) {
  const findings = yield* Findings.Findings;
  const graph = buildOrder(repo.members.filter((member) => !Packages.isApp({ ...repo, member })));
  for (const { member, names } of cyclesIn(graph)) {
    yield* findings.report({
      location: Packages.manifestPath({ path: repo.path, member }),
      problem: `${names.join(" -> ")} is a cycle, which stops vp run -r build once one of them has a build script`,
      fix: Findings.manual(
        "drop one of these dependencies, or move what they share into a package both depend on",
      ),
    });
  }
});

/**
 * The field a Repo dependency of a member goes in when none is asked for:
 * `devDependencies` for a public CLI, which syncing leaves no `dependencies`,
 * and `dependencies` for any other package.
 *
 * @internal
 */
export const defaultFieldOf = (options: Parameters<typeof Packages.isPublicCli>[0]) =>
  Packages.isPublicCli(options) ? "devDependencies" : "dependencies";

/**
 * What `dep add` offers as the dependency of `target` in `field`, or in the
 * target's own default field: every package with `exports` or `bin` but an app,
 * the target and those already in that field. Those it would refuse for what
 * the target is, such as a private one for a public target, stay, so the
 * refusal can say why.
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
