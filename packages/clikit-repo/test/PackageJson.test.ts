import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import * as Draft from "@camocado/clikit/Draft";
import { TestDraft } from "@camocado/clikit/testing";
import * as PackageJson from "@camocado/clikit-repo/PackageJson";

/**
 * Guards the package boundary: `src/internal` must stay unreachable from
 * outside. If the `exports` map ever stops blocking it, this suppression
 * becomes unused and `vpr check` fails.
 */
// @ts-expect-error internals are not importable across the package boundary
export type BoundaryGuard = typeof import("@camocado/clikit-repo/internal/json");

const FILE = "/repo/packages/a/package.json";

const inFile = <A, E>(json: object | string, effect: Effect.Effect<A, E, Draft.Draft>) =>
  effect.pipe(
    Effect.provide(
      TestDraft.layer({
        files: { [FILE]: typeof json === "string" ? json : `${JSON.stringify(json, null, 2)}\n` },
      }),
    ),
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

  it.effect.each(["not json", "[]", '{ "name": 1 }'])("refuses %s, naming the file", (text) =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(inFile(text, PackageJson.read(FILE)));
      expect(error).toMatchObject({ _tag: "InvalidPackageJson", path: FILE });
    }),
  );

  it.effect("lists a dependency in one field, sorted, taking it out of the others", () =>
    Effect.gen(function* () {
      const { json, keys } = yield* after(
        {
          name: "a",
          dependencies: { z: "1", b: "1" },
          devDependencies: { m: "1" },
          type: "module",
        },
        PackageJson.setDependency(FILE, { field: "dependencies", name: "m", specifier: "^2" }),
      );
      expect(json).toEqual({
        name: "a",
        dependencies: { b: "1", m: "^2", z: "1" },
        type: "module",
      });
      expect(Object.keys(json["dependencies"] ?? {})).toEqual(["b", "m", "z"]);
      expect(keys).toEqual(["name", "dependencies", "type"]);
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

  it.effect("adds a script beside the others", () =>
    Effect.gen(function* () {
      const { json } = yield* after(
        { scripts: { test: "vitest" } },
        PackageJson.setScript(FILE, { name: "build", command: "tsc" }),
      );
      expect(json).toEqual({ scripts: { test: "vitest", build: "tsc" } });
    }),
  );

  it("gives the dependencies of the fields asked for, in field order", () => {
    const manifest = { dependencies: { a: "1" }, devDependencies: { b: "2" } };
    expect(PackageJson.dependencies(manifest, ["dependencies"])).toEqual([
      { field: "dependencies", name: "a", specifier: "1" },
    ]);
    expect(PackageJson.dependencies(manifest).map(({ name }) => name)).toEqual(["a", "b"]);
  });
});
