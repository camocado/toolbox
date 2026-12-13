/**
 * How the packages of a Repo depend on each other, as Effect's `Graph`: ask it
 * for an order (`Graph.topo`), a cycle (`Graph.findCycle`) or a path
 * (`Graph.dijkstra`).
 *
 * @since 1.0.0
 */
import { Graph, Option } from "effect";
import * as PackageJson from "./PackageJson.ts";
import type * as Repo from "./Repo.ts";

/**
 * The packages of a Repo, with an edge from each to every one it depends on,
 * carrying the dependency it was listed as.
 *
 * @category models
 * @since 1.0.0
 */
export type DependencyGraph = Graph.DirectedGraph<Repo.Package, PackageJson.Dependency>;

/**
 * The graph of `packages`, through the dependencies listed in `fields`, or in
 * any. A dependency on a name none of them has, such as one from npm, is left out.
 *
 * **Example** (Whether the packages can be built)
 *
 * ```ts
 * import { Effect, Graph } from "effect"
 * import * as DependencyGraph from "@camocado/clikit-repo/DependencyGraph"
 * import * as Repo from "@camocado/clikit-repo/Repo"
 *
 * const buildable = Effect.gen(function* () {
 *   const packages = yield* (yield* Repo.Repo).packages
 *   const fields = ["dependencies", "peerDependencies"] as const
 *   return Graph.isAcyclic(DependencyGraph.make(packages, { fields }))
 * })
 * ```
 *
 * @category constructors
 * @since 1.0.0
 */
export const make = (
  packages: ReadonlyArray<Repo.Package>,
  options: { readonly fields?: ReadonlyArray<PackageJson.DependencyField> } = {},
): DependencyGraph =>
  Graph.directed<Repo.Package, PackageJson.Dependency>((graph) => {
    const nodes = packages.map((one) => ({ one, index: Graph.addNode(graph, one) }));
    const byName = new Map(nodes.map(({ one, index }) => [one.manifest.name, index]));
    for (const { one, index } of nodes) {
      for (const dependency of PackageJson.dependencies(one.manifest, options.fields)) {
        const target = byName.get(dependency.name);
        if (target !== undefined) {
          Graph.addEdge(graph, index, target, dependency);
        }
      }
    }
  });

/**
 * A package that depends on another, and how it lists it.
 *
 * @category models
 * @since 1.0.0
 */
export interface Dependent {
  /** The package that lists it. */
  readonly package: Repo.Package;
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
export const dependents = (graph: DependencyGraph, name: string): ReadonlyArray<Dependent> =>
  Option.toArray(Graph.findNode(graph, ({ manifest }) => manifest.name === name))
    .flatMap((index) => Graph.incomingEdges(graph, index))
    .flatMap((index) => Option.toArray(Graph.getEdge(graph, index)))
    .flatMap(({ source, data }) =>
      Option.toArray(Graph.getNode(graph, source)).map((from) => ({
        package: from,
        dependency: data,
      })),
    );
