import { describe, expect, it } from "@effect/vitest";
import * as Graph from "effect/Graph";
import * as Function from "effect/Function";
import * as DependencyGraph from "@camocado/clikit/repo/DependencyGraph";
import type * as PackageJson from "@camocado/clikit/repo/PackageJson";
import type * as Repo from "@camocado/clikit/repo/Repo";

const pkg = (name: string, manifest: PackageJson.PackageJson = {}): Repo.Package => ({
  dir: `/repo/packages/${name}`,
  patterns: ["packages/*"],
  json: {},
  manifest: { name, ...manifest },
});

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
});
