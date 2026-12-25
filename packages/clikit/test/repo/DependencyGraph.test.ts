import { describe, expect, it } from "@effect/vitest";
import * as Graph from "effect/Graph";
import * as Function from "effect/Function";
import * as Option from "effect/Option";
import * as DependencyGraph from "@camocado/clikit/repo/DependencyGraph";
import type * as PackageJson from "@camocado/clikit/repo/PackageJson";
import type * as Repo from "@camocado/clikit/repo/Repo";

const pkg = (name: string, manifest: PackageJson.PackageJson = {}): Repo.Package => ({
  dir: { absolute: `/repo/packages/${name}`, relative: `packages/${name}` },
  patterns: ["packages/*"],
  json: {},
  manifest: { name, ...manifest },
});

const namesOf = (packages: ReadonlyArray<Repo.Package>) =>
  packages.map(({ manifest }) => manifest.name);

const packages = [
  pkg("app", { dependencies: { ui: "workspace:*", react: "^20" }, devDependencies: { core: "*" } }),
  pkg("ui", { dependencies: { core: "workspace:*" } }),
  pkg("core", { devDependencies: { ui: "workspace:*" } }),
];

describe("DependencyGraph", () => {
  it("orders packages through only the fields asked for", () => {
    const built = DependencyGraph.make(packages, {
      where: ({ field }) => field === "dependencies",
    });
    expect(Array.from(Graph.values(Graph.topo(built)), ({ manifest }) => manifest.name)).toEqual([
      "app",
      "ui",
      "core",
    ]);
  });

  it("counts every field when none is asked for", () => {
    // ui and core need each other once tests count.
    expect(Graph.isAcyclic(DependencyGraph.make(packages))).toBe(false);
  });

  it("gives who depends on a name that two packages have", () => {
    const twice = [pkg("core"), pkg("core"), pkg("ui", { dependencies: { core: "*" } })];
    const dependents = DependencyGraph.dependents(DependencyGraph.make(twice), "core");
    expect(dependents.map((one) => one.package.manifest.name)).toEqual(["ui"]);
  });

  it("gives who depends on a package, once for each field", () => {
    const dependents = DependencyGraph.dependents(DependencyGraph.make(packages), "core");
    expect(
      dependents.map((one) => [one.package.manifest.name, one.dependency.field]).sort(),
    ).toEqual([
      ["app", "devDependencies"],
      ["ui", "dependencies"],
    ]);
  });

  it("gives no one depending on a name outside the Repo", () => {
    expect(DependencyGraph.dependents(DependencyGraph.make(packages), "react")).toEqual([]);
  });

  it("can be piped, with which dependencies count and without", () => {
    const names = (dependents: ReadonlyArray<DependencyGraph.Dependent>) =>
      dependents.map((one) => one.package.manifest.name);
    const where = ({ field }: PackageJson.Dependency) => field === "dependencies";
    const ofCore = DependencyGraph.dependents("core");
    expect(Function.pipe(packages, DependencyGraph.make({ where }), ofCore, names)).toEqual(["ui"]);
    expect(Function.pipe(packages, DependencyGraph.make(), ofCore, names).sort()).toEqual([
      "app",
      "ui",
    ]);
  });

  describe("the shortest path", () => {
    const chain = DependencyGraph.make([
      pkg("app", { dependencies: { page: "workspace:*", ui: "workspace:*" } }),
      pkg("page", { dependencies: { ui: "workspace:*" } }),
      pkg("ui", { dependencies: { core: "workspace:*" } }),
      pkg("core"),
    ]);

    it("leads from one package to another, both included, by the fewest between", () => {
      const path = DependencyGraph.shortestPath(chain, { from: "app", to: "core" });
      expect(Option.map(path, namesOf)).toEqual(Option.some(["app", "ui", "core"]));
    });

    it.each([
      { what: "against the way they depend", from: "core", to: "app" },
      { what: "to a name outside the Repo", from: "app", to: "react" },
      { what: "from a name outside the Repo", from: "react", to: "app" },
    ])("is none $what", (ends) => {
      expect(DependencyGraph.shortestPath(chain, ends)).toEqual(Option.none());
    });

    it("from a package to itself is that package alone, even when it depends on itself", () => {
      const graph = DependencyGraph.make([pkg("ui", { devDependencies: { ui: "workspace:*" } })]);
      const path = DependencyGraph.shortestPath(graph, { from: "ui", to: "ui" });
      expect(Option.map(path, namesOf)).toEqual(Option.some(["ui"]));
    });

    it("starts from the nearer of two packages with one name", () => {
      const graph = DependencyGraph.make([
        pkg("app", { dependencies: { ui: "workspace:*" } }),
        pkg("app", { dependencies: { core: "workspace:*" } }),
        pkg("ui", { dependencies: { core: "workspace:*" } }),
        pkg("core"),
      ]);
      const path = DependencyGraph.shortestPath(graph, { from: "app", to: "core" });
      expect(Option.map(path, namesOf)).toEqual(Option.some(["app", "core"]));
    });

    it("can be piped", () => {
      const path = Function.pipe(chain, DependencyGraph.shortestPath({ from: "ui", to: "core" }));
      expect(Option.map(path, namesOf)).toEqual(Option.some(["ui", "core"]));
    });
  });

  describe("the shortest cycles", () => {
    /** The names around each cycle in a graph of packages that depend on those listed. */
    const cyclesIn = (dependencies: Record<string, ReadonlyArray<string>>) =>
      DependencyGraph.shortestCycles(
        DependencyGraph.make(
          Object.entries(dependencies).map(([name, on]) =>
            pkg(name, { dependencies: Object.fromEntries(on.map((one) => [one, "workspace:*"])) }),
          ),
        ),
      ).map(namesOf);

    it("are one for each group that depend on each other, from its first package back to it", () => {
      const cycles = cyclesIn({ a: ["b"], b: ["a", "c"], c: ["d"], d: ["e"], e: ["c"], f: ["a"] });
      expect(cycles).toHaveLength(2);
      expect(cycles).toEqual(
        expect.arrayContaining([
          ["a", "b", "a"],
          ["c", "d", "e", "c"],
        ]),
      );
    });

    it("are the shorter one of a group that has a longer one too", () => {
      expect(cyclesIn({ a: ["b", "d"], b: ["c"], c: ["a"], d: ["a"] })).toEqual([["a", "d", "a"]]);
    });

    it("are none for a package that depends only on itself", () => {
      expect(cyclesIn({ a: ["a"] })).toEqual([]);
    });

    it("go round the others when a package in one depends on itself too", () => {
      expect(cyclesIn({ a: ["a", "b"], b: ["a"] })).toEqual([["a", "b", "a"]]);
    });

    it("are none when no packages depend on each other", () => {
      expect(cyclesIn({ a: ["b", "c"], b: ["c"], c: [] })).toEqual([]);
    });
  });
});
