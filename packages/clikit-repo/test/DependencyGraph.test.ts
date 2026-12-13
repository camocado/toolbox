import { describe, expect, it } from "@effect/vitest";
import { Graph, Option } from "effect";
import * as DependencyGraph from "@camocado/clikit-repo/DependencyGraph";
import type * as PackageJson from "@camocado/clikit-repo/PackageJson";
import type * as Repo from "@camocado/clikit-repo/Repo";

const pkg = (name: string, manifest: PackageJson.PackageJson = {}): Repo.Package => ({
  dir: `/repo/packages/${name}`,
  pattern: Option.some("packages/*"),
  json: {},
  manifest: { name, ...manifest },
});

const packages = [
  pkg("app", { dependencies: { ui: "workspace:*", react: "^20" }, devDependencies: { core: "*" } }),
  pkg("ui", { dependencies: { core: "workspace:*" } }),
  pkg("core", { devDependencies: { ui: "workspace:*" } }),
];

describe("DependencyGraph", () => {
  it("orders packages, and finds a cycle, through the fields asked for", () => {
    const built = DependencyGraph.make(packages, {
      where: ({ field }) => field === "dependencies",
    });
    expect(Array.from(Graph.values(Graph.topo(built)), ({ manifest }) => manifest.name)).toEqual([
      "app",
      "ui",
      "core",
    ]);
    expect(Graph.isAcyclic(built)).toBe(true);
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
    expect(DependencyGraph.dependents(DependencyGraph.make(packages), "react")).toEqual([]);
  });
});
