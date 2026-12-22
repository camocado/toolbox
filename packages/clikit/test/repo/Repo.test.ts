import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, layer } from "@effect/vitest";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import * as TestPnpm from "@camocado/clikit/testing/TestPnpm";
import type * as PackageManager from "@camocado/clikit/repo/PackageManager";
import * as Pnpm from "@camocado/clikit/repo/Pnpm";
import * as Repo from "@camocado/clikit/repo/Repo";
import * as Toolchain from "@camocado/clikit/repo/Toolchain";
import * as VitePlus from "@camocado/clikit/repo/VitePlus";
import * as InMemory from "../utils/inMemory.ts";

/**
 * The Repo and its tools over a real folder and the real `vp ls`: nothing here
 * is faked, so a listing that stops being what pnpm gives is caught.
 */

/** Keeps fixtures on this Repo's pnpm. */
const devEngines = Effect.flatMap(Path.Path, (path) =>
  TestPnpm.devEngines(path.resolve(import.meta.dirname, "../../../..")),
);

const pnpmRepo = Effect.map(devEngines, (devEngines) => ({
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
}));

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
      const path = yield* Path.Path;
      const { root, packages } = yield* inRepo(
        yield* fixture(yield* pnpmRepo),
        Effect.flatMap(Repo.Repo, ({ root, packages }) =>
          Effect.map(packages, (all) => ({ root, packages: all })),
        ),
      );
      expect(packages[0]).toMatchObject({ manifest: { name: "root" }, dir: root, patterns: [] });
      expect(
        Object.fromEntries(
          packages
            .slice(1)
            .map(({ manifest, dir, patterns }) => [
              manifest.name,
              { dir: path.relative(root, dir), patterns },
            ]),
        ),
      ).toEqual({
        web: { dir: "apps/web", patterns: ["apps/*"] },
        "@acme/core": { dir: "libs/core", patterns: ["./libs/*", "./libs/**"] },
        "@acme/button": { dir: "libs/ui/button", patterns: ["./libs/**"] },
      });
    }),
  );

  it.effect("reads each manifest as the run has left it", () =>
    Effect.gen(function* () {
      yield* inRepo(
        yield* fixture(yield* pnpmRepo),
        Effect.gen(function* () {
          const repo = yield* Repo.Repo;
          const draft = yield* Draft.Draft;
          yield* draft.writeFileString(`${repo.root}/apps/web/package.json`, '{ "name": "site" }');
          yield* draft.remove(`${repo.root}/libs/core`);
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
        // Supporting none, so every Repo is refused, with the one it was found to use.
        const tools = Toolchain.layer({ packageManagers: [] }).pipe(
          Layer.provide(Layer.succeed(CliKit.Root, yield* fixture(files))),
        );
        const error = yield* Layer.build(tools).pipe(Effect.flip);
        expect(error).toMatchObject({ _tag: "UnsupportedPackageManager" });
        expect("found" in error ? error.found : undefined).toBe(found);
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
      const context = yield* Toolchain.layer({
        packageManagers: [Pnpm.packageManager, deno],
      }).pipe(Layer.provide(Layer.succeed(CliKit.Root, root)), Layer.build);
      const tools = Context.get(context, Toolchain.Toolchain);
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
        const root = yield* fs.realPath(yield* fixture(yield* pnpmRepo));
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
            .pipe(InMemory.withFiles({ "/repo/pnpm-workspace.yaml": text }));
          expect(yield* patterns).toEqual([]);
        }),
    );

    it.effect("refuses a workspace file that lists no patterns, naming it", () =>
      Effect.gen(function* () {
        const files = { "/repo/pnpm-workspace.yaml": "packages: 1\n" };
        const error = yield* Pnpm.packageManager
          .patterns("/repo")
          .pipe(Effect.flip, InMemory.withFiles(files));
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
      Pnpm.packageManager.catalogs("/repo").pipe(InMemory.withFiles(files));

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

  describe("pnpm's overrides", () => {
    const file = "/repo/pnpm-workspace.yaml";
    const overridesIn = (files: Readonly<Record<string, string>>) =>
      Pnpm.packageManager.overrides("/repo").pipe(InMemory.withFiles(files));

    it.effect("are those of the workspace file", () =>
      Effect.gen(function* () {
        expect(yield* overridesIn({ [file]: "overrides:\n  vite@*: 8.0.0\n" })).toEqual({
          file,
          entries: { "vite@*": "8.0.0" },
        });
      }),
    );

    it.effect.each([{}, { [file]: "overrides:\n" }])("have no entries in %j", (files) =>
      Effect.gen(function* () {
        expect(yield* overridesIn(files)).toEqual({ file, entries: {} });
      }),
    );
  });

  // The words, as no run of a CLI here shows them: rk's tests reach only the Repo it can't place.
  it.effect("refuses a Repo on one the CLI doesn't support, naming it and those it does", () =>
    Effect.gen(function* () {
      const root = yield* fixture({ "yarn.lock": "" });
      const error = yield* Layer.build(toolsAt(root)).pipe(Effect.flip);
      expect(error.message).toContain("uses yarn, which isn't supported yet; supported: pnpm");
    }),
  );

  it.effect("has the formatter only when the Repo has it installed", () =>
    Effect.gen(function* () {
      const formatterIn = Effect.fnUntraced(function* (files: Readonly<Record<string, string>>) {
        const context = yield* Layer.build(toolsAt(yield* fixture(files)));
        const tools = Context.get(context, Toolchain.Toolchain);
        return Option.map(tools.formatter, ({ name }) => name);
      });
      expect(yield* formatterIn(yield* pnpmRepo)).toEqual(Option.none());
      expect(
        yield* formatterIn({ ...(yield* pnpmRepo), "node_modules/vite-plus/package.json": "{}" }),
      ).toEqual(Option.some("vp fmt"));
    }),
  );

  it.effect("formats with vp when the Repo's config ignores every file given", () =>
    Effect.gen(function* () {
      const root = yield* fixture({
        "package.json": '{ "name": "root", "private": true }',
        "vite.config.ts": 'export default { fmt: { ignorePatterns: ["**/*.md"] } };\n',
        "A.md": "# A\n",
      });
      const exit = yield* Effect.exit(VitePlus.formatter.format(root, ["A.md"]));
      expect(exit._tag).toBe("Success");
    }),
  );

  it.effect("runs a tool the Repo has, and gives back a failure's exit code", () =>
    Effect.gen(function* () {
      const root = yield* fixture(yield* pnpmRepo);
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
