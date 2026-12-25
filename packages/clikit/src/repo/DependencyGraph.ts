/**
 * How the packages of a Repo depend on each other: who depends on a package, a
 * shortest path from one to another, and the cycles among them. It is Effect's
 * `Graph`, whose functions answer the rest, such as an order (`Graph.topo`).
 *
 * @since 1.0.0
 */
import * as Array from "effect/Array";
import * as Function from "effect/Function";
import * as Graph from "effect/Graph";
import * as Option from "effect/Option";
import * as PackageJson from "./PackageJson.ts";
import type * as Repo from "./Repo.ts";

/**
 * What a package needs to be in a graph: a `Repo.Package`, or a CLI's own type
 * that holds its manifest.
 *
 * @category models
 * @since 1.0.0
 */
export interface Node {
  /** The fields read from its `package.json`. */
  readonly manifest: PackageJson.PackageJson;
}

/**
 * The packages of a Repo, with an edge from each to every one it depends on,
 * carrying the dependency it was listed as.
 *
 * @category models
 * @since 1.0.0
 */
export type DependencyGraph<P extends Node = Repo.Package> = Graph.DirectedGraph<
  P,
  PackageJson.Dependency
>;

/**
 * The graph of `packages`, through the dependencies `where` keeps, or
 * through all. A dependency on a name none of them has, such as one from npm, is left out.
 *
 * **Example** (The packages, each before those it depends on)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as Graph from "effect/Graph"
 * import * as Option from "effect/Option"
 * import * as DependencyGraph from "@camocado/clikit/repo/DependencyGraph"
 * import * as PackageJson from "@camocado/clikit/repo/PackageJson"
 * import * as Repo from "@camocado/clikit/repo/Repo"
 *
 * const ordered = Effect.gen(function* () {
 *   const packages = yield* (yield* Repo.Repo).packages
 *   const graph = DependencyGraph.make(packages, { where: PackageJson.isRepoDependency })
 *   // Packages that depend on each other in a cycle have no order.
 *   return Graph.isAcyclic(graph)
 *     ? Option.some(Array.from(Graph.values(Graph.topo(graph))))
 *     : Option.none()
 * })
 * ```
 *
 * @category constructors
 * @since 1.0.0
 */
export const make: {
  /**
   * The graph of `packages`, through the dependencies `where` keeps, or
   * through all. A dependency on a name none of them has, such as one from npm, is left out.
   *
   * **Example** (The packages, each before those it depends on)
   *
   * ```ts
   * import * as Effect from "effect/Effect"
   * import * as Graph from "effect/Graph"
   * import * as Option from "effect/Option"
   * import * as DependencyGraph from "@camocado/clikit/repo/DependencyGraph"
   * import * as PackageJson from "@camocado/clikit/repo/PackageJson"
   * import * as Repo from "@camocado/clikit/repo/Repo"
   *
   * const ordered = Effect.gen(function* () {
   *   const packages = yield* (yield* Repo.Repo).packages
   *   const graph = DependencyGraph.make(packages, { where: PackageJson.isRepoDependency })
   *   // Packages that depend on each other in a cycle have no order.
   *   return Graph.isAcyclic(graph)
   *     ? Option.some(Array.from(Graph.values(Graph.topo(graph))))
   *     : Option.none()
   * })
   * ```
   *
   * @category constructors
   * @since 1.0.0
   */
  (options?: {
    /** Whether a dependency counts, by its field or its specifier. */
    readonly where?: (dependency: PackageJson.Dependency) => boolean;
  }): <P extends Node>(packages: ReadonlyArray<P>) => DependencyGraph<P>;
  /**
   * The graph of `packages`, through the dependencies `where` keeps, or
   * through all. A dependency on a name none of them has, such as one from npm, is left out.
   *
   * **Example** (The packages, each before those it depends on)
   *
   * ```ts
   * import * as Effect from "effect/Effect"
   * import * as Graph from "effect/Graph"
   * import * as Option from "effect/Option"
   * import * as DependencyGraph from "@camocado/clikit/repo/DependencyGraph"
   * import * as PackageJson from "@camocado/clikit/repo/PackageJson"
   * import * as Repo from "@camocado/clikit/repo/Repo"
   *
   * const ordered = Effect.gen(function* () {
   *   const packages = yield* (yield* Repo.Repo).packages
   *   const graph = DependencyGraph.make(packages, { where: PackageJson.isRepoDependency })
   *   // Packages that depend on each other in a cycle have no order.
   *   return Graph.isAcyclic(graph)
   *     ? Option.some(Array.from(Graph.values(Graph.topo(graph))))
   *     : Option.none()
   * })
   * ```
   *
   * @category constructors
   * @since 1.0.0
   */
  <P extends Node>(
    packages: ReadonlyArray<P>,
    options?: {
      /** Whether a dependency counts, by its field or its specifier. */
      readonly where?: (dependency: PackageJson.Dependency) => boolean;
    },
  ): DependencyGraph<P>;
} = Function.dual(
  (args) => Array.isArray(args[0]),
  <P extends Node>(
    packages: ReadonlyArray<P>,
    options: { readonly where?: (dependency: PackageJson.Dependency) => boolean } = {},
  ): DependencyGraph<P> =>
    Graph.directed<P, PackageJson.Dependency>((graph) => {
      const nodes = packages.map((one) => ({ one, index: Graph.addNode(graph, one) }));
      const { where = () => true } = options;
      for (const { one, index } of nodes) {
        for (const dependency of PackageJson.dependencies(one.manifest).filter(where)) {
          // Every package of that name: two can share one by mistake, and both are depended on.
          for (const target of nodes.filter((node) => node.one.manifest.name === dependency.name)) {
            Graph.addEdge(graph, index, target.index, dependency);
          }
        }
      }
    }),
);

/** Every package named `name`: two can share one by mistake. */
const indicesOf = <P extends Node>(graph: DependencyGraph<P>, name: string) =>
  Graph.findNodes(graph, ({ manifest }) => manifest.name === name);

/** The first package named `name`, which stands for each: whatever depends on one depends on all. */
const indexOf = <P extends Node>(graph: DependencyGraph<P>, name: string) =>
  Array.head(indicesOf(graph, name));

/**
 * A package that depends on another, and how it lists it.
 *
 * @category models
 * @since 1.0.0
 */
export interface Dependent<P extends Node = Repo.Package> {
  /** The package that lists it. */
  readonly package: P;
  /** The dependency as it is listed. */
  readonly dependency: PackageJson.Dependency;
}

/**
 * Every package that depends on the one named `name`, once for each field that
 * lists it.
 *
 * @category getters
 * @since 1.0.0
 */
export const dependents: {
  /**
   * Every package that depends on the one named `name`, once for each field that
   * lists it.
   *
   * @category getters
   * @since 1.0.0
   */
  (name: string): <P extends Node>(graph: DependencyGraph<P>) => ReadonlyArray<Dependent<P>>;
  /**
   * Every package that depends on the one named `name`, once for each field that
   * lists it.
   *
   * @category getters
   * @since 1.0.0
   */
  <P extends Node>(graph: DependencyGraph<P>, name: string): ReadonlyArray<Dependent<P>>;
} = Function.dual(
  2,
  <P extends Node>(graph: DependencyGraph<P>, name: string): ReadonlyArray<Dependent<P>> =>
    indexOf(graph, name)
      .pipe(Option.toArray)
      .flatMap((index) => Graph.incomingEdges(graph, index))
      .flatMap((index) => Graph.getEdge(graph, index).pipe(Option.toArray))
      .flatMap(({ source, data }) =>
        Graph.getNode(graph, source)
          .pipe(Option.toArray)
          .map((from) => ({ package: from, dependency: data })),
      ),
);

/** The packages along a shortest way from one node to another, both included. */
const packagesBetween = <P extends Node>(
  graph: DependencyGraph<P>,
  ends: { readonly from: Graph.NodeIndex; readonly to: Graph.NodeIndex },
): Option.Option<ReadonlyArray<P>> =>
  Graph.dijkstra(graph, { source: ends.from, target: ends.to, cost: () => 1 }).pipe(
    Option.map(({ path }) =>
      path.flatMap((index) => Graph.getNode(graph, index).pipe(Option.toArray)),
    ),
  );

/**
 * A shortest way from one package to another through what each depends on, both
 * included: why the first has the second.
 *
 * **Details**
 *
 * It is none when `from` doesn't lead to `to`, or when either is a name no
 * package in the graph has. From a package to itself, it is that package alone.
 * When two packages share a name by mistake, it starts from the nearer.
 *
 * **Example** (Saying why one package has another)
 *
 * ```ts
 * import * as Function from "effect/Function"
 * import * as Option from "effect/Option"
 * import * as DependencyGraph from "@camocado/clikit/repo/DependencyGraph"
 *
 * const why = Function.pipe(
 *   DependencyGraph.make([
 *     { manifest: { name: "app", dependencies: { ui: "workspace:*" } } },
 *     { manifest: { name: "ui", dependencies: { core: "workspace:*" } } },
 *     { manifest: { name: "core" } }
 *   ]),
 *   DependencyGraph.shortestPath({ from: "app", to: "core" }),
 *   Option.map((path) => path.map(({ manifest }) => manifest.name).join(" -> "))
 * )
 * // => Option.some("app -> ui -> core")
 * ```
 *
 * @category getters
 * @since 1.0.0
 */
export const shortestPath: {
  /**
   * A shortest way from one package to another through what each depends on, both
   * included: why the first has the second.
   *
   * **Details**
   *
   * It is none when `from` doesn't lead to `to`, or when either is a name no
   * package in the graph has. From a package to itself, it is that package alone.
   * When two packages share a name by mistake, it starts from the nearer.
   *
   * **Example** (Saying why one package has another)
   *
   * ```ts
   * import * as Function from "effect/Function"
   * import * as Option from "effect/Option"
   * import * as DependencyGraph from "@camocado/clikit/repo/DependencyGraph"
   *
   * const why = Function.pipe(
   *   DependencyGraph.make([
   *     { manifest: { name: "app", dependencies: { ui: "workspace:*" } } },
   *     { manifest: { name: "ui", dependencies: { core: "workspace:*" } } },
   *     { manifest: { name: "core" } }
   *   ]),
   *   DependencyGraph.shortestPath({ from: "app", to: "core" }),
   *   Option.map((path) => path.map(({ manifest }) => manifest.name).join(" -> "))
   * )
   * // => Option.some("app -> ui -> core")
   * ```
   *
   * @category getters
   * @since 1.0.0
   */
  (ends: {
    /** The name of the package it starts at. */
    readonly from: string;
    /** The name of the package it ends at. */
    readonly to: string;
  }): <P extends Node>(graph: DependencyGraph<P>) => Option.Option<ReadonlyArray<P>>;
  /**
   * A shortest way from one package to another through what each depends on, both
   * included: why the first has the second.
   *
   * **Details**
   *
   * It is none when `from` doesn't lead to `to`, or when either is a name no
   * package in the graph has. From a package to itself, it is that package alone.
   * When two packages share a name by mistake, it starts from the nearer.
   *
   * **Example** (Saying why one package has another)
   *
   * ```ts
   * import * as Function from "effect/Function"
   * import * as Option from "effect/Option"
   * import * as DependencyGraph from "@camocado/clikit/repo/DependencyGraph"
   *
   * const why = Function.pipe(
   *   DependencyGraph.make([
   *     { manifest: { name: "app", dependencies: { ui: "workspace:*" } } },
   *     { manifest: { name: "ui", dependencies: { core: "workspace:*" } } },
   *     { manifest: { name: "core" } }
   *   ]),
   *   DependencyGraph.shortestPath({ from: "app", to: "core" }),
   *   Option.map((path) => path.map(({ manifest }) => manifest.name).join(" -> "))
   * )
   * // => Option.some("app -> ui -> core")
   * ```
   *
   * @category getters
   * @since 1.0.0
   */
  <P extends Node>(
    graph: DependencyGraph<P>,
    ends: {
      /** The name of the package it starts at. */
      readonly from: string;
      /** The name of the package it ends at. */
      readonly to: string;
    },
  ): Option.Option<ReadonlyArray<P>>;
} = Function.dual(
  2,
  <P extends Node>(
    graph: DependencyGraph<P>,
    ends: { readonly from: string; readonly to: string },
  ): Option.Option<ReadonlyArray<P>> =>
    Option.gen(function* () {
      const to = yield* indexOf(graph, ends.to);
      const paths = indicesOf(graph, ends.from).flatMap((from) =>
        Option.toArray(packagesBetween(graph, { from, to })),
      );
      return yield* Array.head(paths.toSorted((one, other) => one.length - other.length));
    }),
);

/**
 * One cycle for each group of packages that all depend on each other, so each
 * problem is reported once: the packages around it, with the first repeated last.
 *
 * **Details**
 *
 * It is a shortest of the cycles through the group's first package, in the order
 * the graph was made from. A package that lists itself is no cycle.
 *
 * **Gotchas**
 *
 * A shorter cycle that leaves out the group's first package isn't the one given.
 *
 * **Example** (Naming the packages in each cycle)
 *
 * ```ts
 * import * as DependencyGraph from "@camocado/clikit/repo/DependencyGraph"
 *
 * const cycles = DependencyGraph.shortestCycles(
 *   DependencyGraph.make([
 *     { manifest: { name: "ui", dependencies: { core: "workspace:*" } } },
 *     { manifest: { name: "core", devDependencies: { ui: "workspace:*" } } }
 *   ])
 * ).map((cycle) => cycle.map(({ manifest }) => manifest.name).join(" -> "))
 * // => ["ui -> core -> ui"]
 * ```
 *
 * @category getters
 * @since 1.0.0
 */
export const shortestCycles = <P extends Node>(
  graph: DependencyGraph<P>,
): ReadonlyArray<Array.NonEmptyReadonlyArray<P>> =>
  Graph.stronglyConnectedComponents(graph)
    .filter((group) => group.length > 1)
    .flatMap((group) => {
      const start = Math.min(...group);
      const waysBack = Graph.successors(graph, start)
        // Itself, when it lists itself, which is no way round.
        .filter((next) => next !== start)
        .flatMap((next) => packagesBetween(graph, { from: next, to: start }).pipe(Option.toArray))
        .sort((a, b) => a.length - b.length);
      return Option.all([Graph.getNode(graph, start), Array.head(waysBack)]).pipe(
        Option.map(([first, back]): Array.NonEmptyReadonlyArray<P> => [first, ...back]),
        Option.toArray,
      );
    });
