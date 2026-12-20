/**
 * How the packages of a Repo depend on each other, as Effect's `Graph`: ask it
 * for an order (`Graph.topo`), a cycle (`Graph.findCycle`) or a path
 * (`Graph.dijkstra`).
 *
 * @since 1.0.0
 */
import { Function, Graph, Option } from "effect";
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
 * Which dependencies a graph has an edge for.
 *
 * @category models
 * @since 1.0.0
 */
export interface Options {
  /** Whether a dependency counts, by its field or its specifier. */
  readonly where?: (dependency: PackageJson.Dependency) => boolean;
}

/**
 * The graph of `packages`, through the dependencies `where` keeps, or
 * through all. A dependency on a name none of them has, such as one from npm, is left out.
 *
 * **Example** (Whether the packages can be built)
 *
 * ```ts
 * import { Effect, Graph } from "effect"
 * import * as DependencyGraph from "@camocado/clikit/repo/DependencyGraph"
 * import * as Repo from "@camocado/clikit/repo/Repo"
 *
 * const buildable = Effect.gen(function* () {
 *   const packages = yield* (yield* Repo.Repo).packages
 *   return Graph.isAcyclic(
 *     DependencyGraph.make(packages, { where: ({ field }) => field !== "devDependencies" })
 *   )
 * })
 * ```
 *
 * @category constructors
 * @since 1.0.0
 */
export const make: {
  (options?: Options): <P extends Node>(packages: ReadonlyArray<P>) => DependencyGraph<P>;
  <P extends Node>(packages: ReadonlyArray<P>, options?: Options): DependencyGraph<P>;
} = Function.dual(
  (args) => Array.isArray(args[0]),
  <P extends Node>(packages: ReadonlyArray<P>, options: Options = {}): DependencyGraph<P> =>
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
  (name: string): <P extends Node>(graph: DependencyGraph<P>) => ReadonlyArray<Dependent<P>>;
  <P extends Node>(graph: DependencyGraph<P>, name: string): ReadonlyArray<Dependent<P>>;
} = Function.dual(
  2,
  <P extends Node>(graph: DependencyGraph<P>, name: string): ReadonlyArray<Dependent<P>> =>
    Graph.findNode(graph, ({ manifest }) => manifest.name === name)
      .pipe(Option.toArray)
      .flatMap((index) => Graph.incomingEdges(graph, index))
      .flatMap((index) => Graph.getEdge(graph, index).pipe(Option.toArray))
      .flatMap(({ source, data }) =>
        Graph.getNode(graph, source)
          .pipe(Option.toArray)
          .map((from) => ({ package: from, dependency: data })),
      ),
);
