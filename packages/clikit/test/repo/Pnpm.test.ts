/**
 * What an override comes to. What `Pnpm` reads from a Repo is in `Repo.test.ts`.
 */
import { describe, expect, it } from "@effect/vitest";
import * as Option from "effect/Option";
import type * as PackageJson from "@camocado/clikit/repo/PackageJson";
import * as Pnpm from "@camocado/clikit/repo/Pnpm";

const catalogs = {
  entries: { default: { vite: "8.0.0", core: "1.0.0" }, tooling: { vite: "npm:core@8.4.2" } },
};

/** What an override of `vite` with `specifier` comes to, in a Repo whose root is `root`. */
const resolved = (specifier: string, root: PackageJson.PackageJson = {}) =>
  Pnpm.resolveOverride({ name: "vite", specifier, catalogs, root });

describe("an override", () => {
  it.each(["8.1.0", "^8.0.0", "npm:core@8.4.2"])("that is %s comes to that", (specifier) => {
    expect(resolved(specifier)).toEqual(Option.some(specifier));
  });

  it.each([
    { specifier: "catalog:", version: "8.0.0" },
    { specifier: "catalog:default", version: "8.0.0" },
    { specifier: "catalog:tooling", version: "npm:core@8.4.2" },
  ])("that is $specifier comes to that catalog's entry", ({ specifier, version }) => {
    expect(resolved(specifier)).toEqual(Option.some(version));
  });

  it("that names another dependency comes to the root's specifier for it", () => {
    expect(resolved("$core", { devDependencies: { core: "2.0.0" } })).toEqual(Option.some("2.0.0"));
  });

  // As pnpm 12 resolved it: `$core` gives `catalog:`, read for the package overridden.
  it("that names a dependency from a catalog comes to the entry of the package overridden", () => {
    expect(resolved("$core", { dependencies: { core: "catalog:" } })).toEqual(Option.some("8.0.0"));
  });

  // The order pnpm 12 has, which differs from the order it lists the fields in.
  it("that names a dependency in several fields goes by optional, then runtime, then dev", () => {
    const root = {
      optionalDependencies: { core: "1.0.0" },
      dependencies: { core: "2.0.0" },
      devDependencies: { core: "3.0.0" },
    };
    const { optionalDependencies: _, ...required } = root;
    expect(resolved("$core", root)).toEqual(Option.some("1.0.0"));
    expect(resolved("$core", required)).toEqual(Option.some("2.0.0"));
  });

  it.each([
    { specifier: "catalog:other", root: {} },
    { specifier: "$core", root: {} },
    { specifier: "$core", root: { peerDependencies: { core: "1.0.0" } } },
  ])("that names what isn't there, $specifier with $root, comes to nothing", (options) => {
    expect(resolved(options.specifier, options.root)).toEqual(Option.none());
  });
});
