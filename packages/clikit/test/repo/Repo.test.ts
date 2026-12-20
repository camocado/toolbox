import { readFileSync } from "node:fs";
import { NodeServices } from "@effect/platform-node";
import { describe, expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, Option, Path, Schema } from "effect";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import * as TestDraft from "@camocado/clikit/testing/TestDraft";
import * as PackageManager from "@camocado/clikit/repo/PackageManager";
import * as Pnpm from "@camocado/clikit/repo/Pnpm";
import * as Repo from "@camocado/clikit/repo/Repo";
import * as Toolchain from "@camocado/clikit/repo/Toolchain";
import * as VitePlus from "@camocado/clikit/repo/VitePlus";

/**
 * The Repo and its tools over a real folder and the real `vp ls`: nothing here
 * is faked, so a listing that stops being what pnpm gives is caught.
 */

const RootManifest = Schema.fromJsonString(
  Schema.Struct({
    devEngines: Schema.Struct({
      packageManager: Schema.Struct({ name: Schema.Literal("pnpm"), version: Schema.String }),
    }),
  }),
);
const { packageManager } = Schema.decodeUnknownSync(RootManifest)(
  readFileSync(new URL("../../../../package.json", import.meta.url), "utf8"),
).devEngines;

// Keeps fixtures off the registry: without a version, `vp` looks up the latest pnpm there, and
// unless `onFail` is "ignore", pnpm looks up the version it's given.
const devEngines = { packageManager: { ...packageManager, onFail: "ignore" } };

const PNPM = {
  "pnpm-workspace.yaml": "packages:\n  - apps/*\n  - ./libs/*\n  - ./libs/**\n  - '!libs/old'\n",
  "package.json": JSON.stringify({
    name: "root",
    private: true,
    devEngines,
  }),
  "apps/web/package.json": '{ "name": "web" }',
  "libs/core/package.json": '{ "name": "@acme/core" }',
  "libs/ui/button/package.json": '{ "name": "@acme/button" }',
  "libs/old/package.json": '{ "name": "@acme/old" }',
  "elsewhere/package.json": '{ "name": "elsewhere" }',
};

const fixture = Effect.fnUntraced(function* (files: Readonly<Record<string, string>>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "clikit-" });
  for (const [file, text] of Object.entries(files)) {
    yield* fs.makeDirectory(path.dirname(path.join(root, file)), { recursive: true });
    yield* fs.writeFileString(path.join(root, file), text);
  }
  return root;
});

const toolsAt = (root: string) =>
  Toolchain.layer({
    packageManagers: [VitePlus.pnpm],
    formatters: [VitePlus.formatter],
  }).pipe(Layer.provide(Layer.succeed(CliKit.Root, root)));

const inRepo = <A, E>(
  root: string,
  effect: Effect.Effect<A, E, Repo.Repo | Toolchain.Toolchain | Draft.Draft>,
) =>
  effect.pipe(
    Effect.provide(
      Repo.layer.pipe(
        Layer.provide(Layer.succeed(CliKit.Root, root)),
        Layer.provideMerge(toolsAt(root)),
        Layer.merge(Draft.layerFileSystem),
      ),
    ),
  );

layer(NodeServices.layer)("Repo", (it) => {
  it.effect("lists every package with every pattern that matches it, the root first", () =>
    Effect.gen(function* () {
      const packages = yield* inRepo(
        yield* fixture(PNPM),
        Effect.flatMap(Repo.Repo, (repo) => repo.packages),
      );
      expect(packages[0]).toMatchObject({ manifest: { name: "root" }, patterns: [] });
      expect(
        Object.fromEntries(
          packages.slice(1).map(({ manifest, patterns }) => [manifest.name, patterns]),
        ),
      ).toEqual({
        web: ["apps/*"],
        "@acme/core": ["./libs/*", "./libs/**"],
        "@acme/button": ["./libs/**"],
      });
    }),
  );

  it.effect("finds a package by its name, and by a path inside it", () =>
    Effect.gen(function* () {
      const root = yield* fixture(PNPM);
      const path = yield* Path.Path;
      yield* inRepo(
        root,
        Effect.gen(function* () {
          const repo = yield* Repo.Repo;
          const core = yield* repo.find("@acme/core");
          expect(core.dir).toBe(path.join(repo.root, "libs/core"));
          expect(yield* repo.containing(path.join(core.dir, "src/a.ts"))).toEqual(
            Option.some(core),
          );
          const error = yield* Effect.flip(repo.find("@acme/gone"));
          expect(error).toMatchObject({ _tag: "UnknownPackage", packageName: "@acme/gone" });
        }),
      );
    }),
  );

  it.effect("reads each manifest as the run has left it", () =>
    Effect.gen(function* () {
      yield* inRepo(
        yield* fixture(PNPM),
        Effect.gen(function* () {
          const repo = yield* Repo.Repo;
          const draft = yield* Draft.Draft;
          const web = yield* repo.find("web");
          yield* draft.writeFileString(`${web.dir}/package.json`, '{ "name": "site" }');
          yield* draft.remove((yield* repo.find("@acme/core")).dir);
          const names = (yield* repo.packages).map(({ manifest }) => manifest.name);
          expect(names.sort()).toEqual(["@acme/button", "root", "site"]);
        }),
      );
    }),
  );
});

layer(NodeServices.layer)("Toolchain", (it) => {
  describe("finds the package manager from", () => {
    it.effect.each([
      { files: { "pnpm-workspace.yaml": "" }, found: "pnpm" },
      { files: { "package-lock.json": "{}" }, found: "npm" },
      { files: { "yarn.lock": "" }, found: "yarn" },
      { files: { "bun.lock": "" }, found: "bun" },
      { files: { "package.json": '{ "packageManager": "yarn@4.9.0" }' }, found: "yarn" },
      {
        files: {
          "package.json": '{ "devEngines": { "packageManager": { "name": "pnpm" } } }',
          "package-lock.json": "{}",
        },
        found: "pnpm",
      },
      {
        files: {
          "package.json":
            '{ "devEngines": { "packageManager": [{ "name": "yarn" }] }, "packageManager": 1 }',
          "package-lock.json": "{}",
        },
        found: "yarn",
      },
      { files: { "package.json": '{ "packageManager": "deno@3.0.0" }' }, found: "deno" },
      { files: {}, found: undefined },
    ])("$files: $found", ({ files, found }) =>
      Effect.gen(function* () {
        const detected = yield* PackageManager.detect(yield* fixture(files));
        expect(Option.getOrUndefined(detected)).toBe(found);
      }),
    );
  });

  it.effect("takes a package manager nobody here has heard of, as one value", () =>
    Effect.gen(function* () {
      const deno: PackageManager.PackageManager = {
        ...Pnpm.packageManager,
        name: "deno",
        files: ["deno.lock"],
      };
      const root = yield* fixture({ "deno.lock": "" });
      const tools = yield* Toolchain.Toolchain.pipe(
        Effect.provide(
          Toolchain.layer({ packageManagers: [Pnpm.packageManager, deno] }).pipe(
            Layer.provide(Layer.succeed(CliKit.Root, root)),
          ),
        ),
      );
      expect(tools.packageManager).toBe("deno");
    }),
  );

  describe("pnpm, with Vite+ and without", () => {
    it.effect.each([
      { name: "pnpm", manager: Pnpm.packageManager },
      { name: "vp", manager: VitePlus.pnpm },
    ])("$name lists the same packages", ({ manager }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const root = yield* fs.realPath(yield* fixture(PNPM));
        const listed = (yield* manager.packages(root)).map((dir) => dir.slice(root.length)).sort();
        expect(listed).toEqual(["", "/apps/web", "/libs/core", "/libs/ui/button"]);
      }),
    );

    it.effect.each(["", "# nothing yet\n", "packages:\n"])(
      "has no patterns in a workspace file holding %j",
      (text) =>
        Effect.gen(function* () {
          const patterns = Pnpm.packageManager
            .patterns("/repo")
            .pipe(
              Effect.provide(TestDraft.layer({ files: { "/repo/pnpm-workspace.yaml": text } })),
            );
          expect(yield* patterns).toEqual([]);
        }),
    );

    it.effect("refuses a workspace file that lists no patterns, naming it", () =>
      Effect.gen(function* () {
        const files = { "/repo/pnpm-workspace.yaml": "packages: 1\n" };
        const error = yield* Pnpm.packageManager
          .patterns("/repo")
          .pipe(Effect.flip, Effect.provide(TestDraft.layer({ files })));
        expect(error).toMatchObject({
          _tag: "InvalidWorkspace",
          path: "/repo/pnpm-workspace.yaml",
        });
      }),
    );
  });

  describe("pnpm's catalogs", () => {
    const file = "/repo/pnpm-workspace.yaml";
    const catalogsIn = (files: Readonly<Record<string, string>>) =>
      Pnpm.packageManager.catalogs("/repo").pipe(Effect.provide(TestDraft.layer({ files })));

    it.effect("are those of the workspace file, the unnamed one as default", () =>
      Effect.gen(function* () {
        const text = "catalog:\n  zod: 4.0.0\ncatalogs:\n  peers:\n    effect: ~4.2.1\n  empty:\n";
        expect(yield* catalogsIn({ [file]: text })).toEqual({
          file,
          entries: { default: { zod: "4.0.0" }, peers: { effect: "~4.2.1" } },
        });
      }),
    );

    it.effect.each([{}, { [file]: "" }, { [file]: "catalog:\ncatalogs:\n" }])(
      "have no entries in %j",
      (files) =>
        Effect.gen(function* () {
          expect(yield* catalogsIn(files)).toEqual({ file, entries: {} });
        }),
    );

    it.effect("are refused when pnpm couldn't read them, naming the file", () =>
      Effect.gen(function* () {
        const error = yield* Effect.flip(catalogsIn({ [file]: "catalogs: 1\n" }));
        expect(error).toMatchObject({ _tag: "InvalidWorkspace", path: file });
      }),
    );
  });

  it.effect("pnpm's overrides are those of the workspace file, and none without one", () =>
    Effect.gen(function* () {
      const file = "/repo/pnpm-workspace.yaml";
      const overridesIn = (files: Readonly<Record<string, string>>) =>
        Pnpm.packageManager.overrides("/repo").pipe(Effect.provide(TestDraft.layer({ files })));
      expect(yield* overridesIn({ [file]: "overrides:\n  vite@*: 8.0.0\n" })).toEqual({
        file,
        entries: { "vite@*": "8.0.0" },
      });
      expect(yield* overridesIn({ [file]: "overrides:\n" })).toEqual({ file, entries: {} });
      expect(yield* overridesIn({})).toEqual({ file, entries: {} });
    }),
  );

  it.effect("refuses a Repo on one the CLI doesn't support, naming it", () =>
    Effect.gen(function* () {
      const root = yield* fixture({ "yarn.lock": "" });
      const error = yield* Effect.flip(Effect.provide(Toolchain.Toolchain, toolsAt(root)));
      expect(error).toMatchObject({ _tag: "UnsupportedPackageManager", found: "yarn" });
      expect(error.message).toContain("uses yarn, which isn't supported yet; supported: pnpm");
    }),
  );

  it.effect("has the formatter only when the Repo has it installed", () =>
    Effect.gen(function* () {
      const formatterIn = Effect.fnUntraced(function* (files: Readonly<Record<string, string>>) {
        const tools = yield* Effect.provide(Toolchain.Toolchain, toolsAt(yield* fixture(files)));
        return Option.map(tools.formatter, ({ name }) => name);
      });
      expect(yield* formatterIn(PNPM)).toEqual(Option.none());
      expect(yield* formatterIn({ ...PNPM, "node_modules/vite-plus/package.json": "{}" })).toEqual(
        Option.some("vp fmt"),
      );
    }),
  );

  it.effect("runs a tool the Repo has, and gives back a failure's exit code", () =>
    Effect.gen(function* () {
      const root = yield* fixture(PNPM);
      const ran = yield* inRepo(
        root,
        Effect.flatMap(Toolchain.Toolchain, (tools) =>
          tools.exec(["node", "-e", "console.log('hi'); process.exit(3)"]),
        ),
      );
      expect(ran).toMatchObject({ output: "hi\n", exitCode: 3 });
    }),
  );
});
