import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Function from "effect/Function";
import * as Option from "effect/Option";
import type * as Draft from "@camocado/clikit/Draft";
import * as PackageJson from "@camocado/clikit/repo/PackageJson";
import * as InMemory from "../utils/inMemory.ts";

const FILE = "/repo/packages/a/package.json";

const inFile = <A, E>(json: object | string, effect: Effect.Effect<A, E, Draft.Draft>) =>
  effect.pipe(
    InMemory.withFiles({
      [FILE]: typeof json === "string" ? json : `${JSON.stringify(json, null, 2)}\n`,
    }),
  );

/** The file's value once `edit` ran, and its keys in order. */
const after = <E>(json: object, edit: Effect.Effect<void, E, Draft.Draft>) =>
  inFile(
    json,
    Effect.gen(function* () {
      yield* edit;
      const { json } = yield* PackageJson.read(FILE);
      return { json, keys: Object.keys(json) };
    }),
  );

describe("PackageJson", () => {
  it.effect("reads the fields it knows, and everything in the file", () =>
    Effect.gen(function* () {
      const read = yield* inFile({ name: "@a/b", custom: { x: 1 } }, PackageJson.read(FILE));
      expect(read).toEqual({
        json: { name: "@a/b", custom: { x: 1 } },
        manifest: { name: "@a/b" },
      });
    }),
  );

  it.effect.each<PackageJson.PackageJson>([
    { exports: "./index.js" },
    { exports: ["./index.js", "./fallback.js"] },
    { exports: { ".": { types: "./index.d.ts", default: "./index.js" }, "./internal/*": null } },
    { imports: { "#src/*": "./src/*.ts" } },
    { license: "MIT" },
    { license: { type: "MIT", url: "https://example.com/license" } },
    { license: ["MIT", { type: "Apache-2.0" }] },
    { publishConfig: { access: "public", exports: { ".": "./dist/index.js" } } },
  ])("reads %j", (fields) =>
    Effect.gen(function* () {
      const { manifest } = yield* inFile(fields, PackageJson.read(FILE));
      expect(manifest).toEqual(fields);
    }),
  );

  it.effect.each(Object.keys(PackageJson.PackageJson.fields))(
    "reads %s: null as left out",
    (field) =>
      Effect.gen(function* () {
        const read = yield* inFile({ [field]: null }, PackageJson.read(FILE));
        expect(read).toEqual({ json: { [field]: null }, manifest: {} });
      }),
  );

  it.effect.each([
    { field: "exports", value: 1 },
    { field: "imports", value: "./src/index.ts" },
    { field: "license", value: 1 },
    { field: "publishConfig", value: "public" },
  ])("refuses $field of the wrong shape, naming the file and the field", ({ field, value }) =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(inFile({ [field]: value }, PackageJson.read(FILE)));
      expect(error).toMatchObject({ _tag: "InvalidPackageJson", path: FILE });
      expect(error.message).toContain(FILE);
      expect(error.message).toContain(`["${field}"]`);
    }),
  );

  it.effect.each(["not json", "[]", '{ "name": 1 }'])("refuses %s, naming the file", (text) =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(inFile(text, PackageJson.read(FILE)));
      expect(error).toMatchObject({ _tag: "InvalidPackageJson", path: FILE });
    }),
  );

  it.effect("lists a dependency in its field in name order", () =>
    Effect.gen(function* () {
      const { json } = yield* after(
        { dependencies: { z: "1", b: "1" } },
        PackageJson.setDependency(FILE, { field: "dependencies", name: "m", specifier: "^2" }),
      );
      expect(Object.entries(json["dependencies"] ?? {})).toEqual([
        ["b", "1"],
        ["m", "^2"],
        ["z", "1"],
      ]);
    }),
  );

  it.effect("takes a dependency it lists out of the other fields, and a field left empty", () =>
    Effect.gen(function* () {
      const { json } = yield* after(
        { name: "a", dependencies: { b: "1" }, devDependencies: { m: "1" } },
        PackageJson.setDependency(FILE, { field: "dependencies", name: "m", specifier: "^2" }),
      );
      expect(json).toEqual({ name: "a", dependencies: { b: "1", m: "^2" } });
    }),
  );

  it.effect("changes the specifier of a field's only dependency where it is", () =>
    Effect.gen(function* () {
      const { json, keys } = yield* after(
        { dependencies: { m: "1" }, type: "module" },
        PackageJson.setDependency(FILE, { field: "dependencies", name: "m", specifier: "2" }),
      );
      expect(json).toEqual({ dependencies: { m: "2" }, type: "module" });
      expect(keys).toEqual(["dependencies", "type"]);
    }),
  );

  it.effect("takes a dependency out of every field, and a field left empty with it", () =>
    Effect.gen(function* () {
      const { json } = yield* after(
        { dependencies: { m: "1" }, devDependencies: { m: "1", n: "1" } },
        PackageJson.removeDependency(FILE, "m"),
      );
      expect(json).toEqual({ devDependencies: { n: "1" } });
    }),
  );

  describe("a name", () => {
    it.each([
      { name: "@acme/widget", scope: Option.some("@acme"), unscoped: "widget" },
      { name: "widget", scope: Option.none(), unscoped: "widget" },
      { name: "@acme", scope: Option.none(), unscoped: "@acme" },
      { name: "acme/widget", scope: Option.none(), unscoped: "acme/widget" },
    ])("$name is split into its scope and the rest", ({ name, ...parts }) => {
      expect(PackageJson.splitName(name)).toEqual(parts);
    });

    it.each([
      { name: "@acme/widget", scoped: true },
      { name: "widget", scoped: false },
    ])("$name is scoped: $scoped", ({ name, scoped }) => {
      expect(PackageJson.isScoped(name)).toBe(scoped);
    });
  });

  describe("the commands in bin", () => {
    it.each<{
      readonly of: string;
      readonly manifest: PackageJson.PackageJson;
      readonly names: ReadonlyArray<string>;
    }>([
      {
        of: "a map are its keys",
        manifest: { name: "@acme/a", bin: { b: "./b.js", c: "./c.js" } },
        names: ["b", "c"],
      },
      {
        of: "a map leave out a scope, as npm does",
        manifest: { name: "a", bin: { "@acme/b": "./b.js", c: "./c.js" } },
        names: ["b", "c"],
      },
      {
        of: "a lone file is the package's name",
        manifest: { name: "a", bin: "./b.js" },
        names: ["a"],
      },
      {
        of: "a lone file leaves out the scope",
        manifest: { name: "@acme/a", bin: "./b.js" },
        names: ["a"],
      },
      { of: "a lone file with no name are none", manifest: { bin: "./b.js" }, names: [] },
      { of: "a package without one are none", manifest: { name: "a" }, names: [] },
    ])("of $of", ({ manifest, names }) => {
      expect(PackageJson.binNames(manifest)).toEqual(names);
    });
  });

  describe("the entry points in exports", () => {
    it.each<{
      readonly of: string;
      readonly manifest: PackageJson.PackageJson;
      readonly entryPoints: ReadonlyArray<string>;
    }>([
      {
        of: "subpaths are each of them but one blocked",
        manifest: {
          exports: { ".": "./a.js", "./b": { default: "./b.js" }, "./internal/*": null },
        },
        entryPoints: [".", "./b"],
      },
      {
        of: "blocked subpaths alone are none",
        manifest: { exports: { ".": null, "./internal/*": null } },
        entryPoints: [],
      },
      { of: "one target are the root", manifest: { exports: "./a.js" }, entryPoints: ["."] },
      {
        of: "a list of targets are the root",
        manifest: { exports: ["./a.js"] },
        entryPoints: ["."],
      },
      {
        of: "conditions are the root",
        manifest: { exports: { import: "./a.js", default: "./b.js" } },
        entryPoints: ["."],
      },
      { of: "an empty object are none", manifest: { exports: {} }, entryPoints: [] },
      { of: "a package without any are none", manifest: { main: "./a.js" }, entryPoints: [] },
    ])("of $of", ({ manifest, entryPoints }) => {
      expect(PackageJson.entryPoints(manifest)).toEqual(entryPoints);
    });
  });

  describe("dependencies", () => {
    const manifest = { dependencies: { a: "1" }, devDependencies: { b: "2" } };

    it("are those of the fields asked for", () => {
      expect(PackageJson.dependencies(manifest, ["dependencies"])).toEqual([
        { field: "dependencies", name: "a", specifier: "1" },
      ]);
    });

    it("are every field's, in field order, when none is asked for", () => {
      expect(PackageJson.dependencies(manifest).map(({ name }) => name)).toEqual(["a", "b"]);
    });

    it("can be piped", () => {
      expect(Function.pipe(manifest, PackageJson.dependencies(["devDependencies"]))).toEqual([
        { field: "devDependencies", name: "b", specifier: "2" },
      ]);
    });
  });

  describe("a Repo dependency", () => {
    const listed = (specifier: string): PackageJson.Dependency => ({
      field: "dependencies",
      name: "b",
      specifier,
    });

    it.each([
      "workspace:*",
      "workspace:^",
      "workspace:~",
      "workspace:1.2.3",
      "workspace:^1.2.3",
      "workspace:../b",
      "workspace:other@*",
    ])("is one asked for as %s", (specifier) => {
      expect(PackageJson.isRepoDependency(listed(specifier))).toBe(true);
    });

    it.each(["^1.2.3", "*", "catalog:", "npm:other@^1.2.3", "link:../b"])(
      "is not one asked for as %s",
      (specifier) => {
        expect(PackageJson.isRepoDependency(listed(specifier))).toBe(false);
      },
    );

    it("is listed from any field, without what comes from npm", () => {
      const manifest = {
        dependencies: { a: "workspace:*", effect: "^4.2.1" },
        peerDependencies: { b: "workspace:^" },
        devDependencies: { c: "catalog:" },
        optionalDependencies: { d: "workspace:../d" },
      };
      expect(PackageJson.repoDependencies(manifest)).toEqual([
        { field: "dependencies", name: "a", specifier: "workspace:*" },
        { field: "peerDependencies", name: "b", specifier: "workspace:^" },
        { field: "optionalDependencies", name: "d", specifier: "workspace:../d" },
      ]);
    });
  });
});
