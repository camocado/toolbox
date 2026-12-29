import { fileURLToPath } from "node:url";
import * as NodePath from "@effect/platform-node/NodePath";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, layer } from "@effect/vitest";
import * as Config from "effect/Config";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Predicate from "effect/Predicate";
import * as Record from "effect/Record";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Sink from "effect/Sink";
import * as Stdio from "effect/Stdio";
import * as Stream from "effect/Stream";
import * as Yaml from "effect/encoding/Yaml";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import * as TestFileSystem from "@camocado/clikit/testing/TestFileSystem";
import * as TestPnpm from "@camocado/clikit/testing/TestPnpm";
import * as Formatter from "@camocado/clikit/repo/Formatter";
import * as PackageJson from "@camocado/clikit/repo/PackageJson";
import * as PackageManager from "@camocado/clikit/repo/PackageManager";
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
  "pnpm-workspace.yaml":
    "packages:\n  - .\n  - apps/*\n  - ./libs/*\n  - ./libs/**\n  - '!libs/old'\n",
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

/** What `pnpm-lock.yaml` says each override comes to. */
const Lockfile = Schema.Struct({ overrides: Schema.Record(Schema.String, Schema.String) });

const toolsAt = (root: string) =>
  Toolchain.layer({
    packageManagers: [VitePlus.pnpm],
    formatters: [VitePlus.formatter],
  }).pipe(Layer.provide(Layer.succeed(CliKit.Root, root)));

/** One package manager of those a CLI can list, in the Repo at `root`. */
const managerAt = (root: string, { layer }: PackageManager.Definition) =>
  layer.pipe(
    Layer.provide(Layer.succeed(CliKit.Root, root)),
    // One value for the Repo of every test.
    Layer.fresh,
    Layer.build,
    Effect.map(Context.get(PackageManager.PackageManager)),
  );

/** This Repo's root, whose Vite+ a fixture borrows. */
const TOOLBOX = fileURLToPath(new URL("../../../..", import.meta.url));

/** Installs a tool in the Repo at `root`, `hello`, which runs `script`, and Vite+ when `vitePlus`. */
const addTool = Effect.fnUntraced(function* (
  root: string,
  options: { readonly script: string; readonly vitePlus: boolean },
) {
  const fs = yield* FileSystem.FileSystem;
  const bin = `${root}/node_modules/.bin`;
  yield* fs.makeDirectory(bin, { recursive: true });
  yield* fs.writeFileString(`${bin}/hello`, `#!/bin/sh\n${options.script}\n`);
  yield* fs.chmod(`${bin}/hello`, 0o755);
  // Without one, the global `vp` looks up the latest Node online.
  yield* fs.writeFileString(`${root}/.node-version`, process.versions.node);
  if (options.vitePlus) {
    yield* fs.symlink(`${TOOLBOX}/node_modules/vite-plus`, `${root}/node_modules/vite-plus`);
  }
});

/** The first folder of the tests' own `PATH` that has `program`, but for a Repo's. */
const folderWith = Effect.fnUntraced(function* (program: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const folders = (yield* Config.String("PATH")).split(":");
  return yield* Effect.findFirst(
    folders.filter((folder) => !folder.includes("node_modules")),
    (folder) => fs.exists(path.join(folder, program)),
  ).pipe(Effect.flatMap(Effect.fromOption));
});

/** The folders of a `PATH` with this Repo's own `vp`, first as under `vpr`, and the Node it runs on. */
const ownVp = Effect.map(Path.Path, (path) => [
  path.join(TOOLBOX, "node_modules/.bin"),
  path.dirname(process.execPath),
]);

/** The folder of a `PATH` with the global `vp` alone, which is installed with a `pnpm` beside it. */
const globalVp = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const installed = yield* folderWith("vp");
  const alone = yield* fs.makeTempDirectoryScoped({ prefix: "clikit-vp-" });
  yield* fs.symlink(yield* fs.realPath(path.join(installed, "vp")), path.join(alone, "vp"));
  return [alone];
});

/** The folders of a `PATH` with pnpm, and the Node it runs on. */
const withPnpm = Effect.gen(function* () {
  const path = yield* Path.Path;
  return [yield* folderWith("pnpm"), path.dirname(process.execPath)];
});

/** A Repo installed with one dependency, `a`, whose package.json has gained another, `b`, since. */
const behindItsManifest = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const manifest = { name: "root", private: true, devEngines: yield* devEngines };
  const listing = (...names: ReadonlyArray<string>) =>
    JSON.stringify({
      ...manifest,
      dependencies: Object.fromEntries(names.map((name) => [name, `link:./${name}`])),
    });
  const root = yield* fixture({
    "package.json": listing("a"),
    "pnpm-workspace.yaml": "packages: []\n",
    "a/package.json": '{ "name": "a" }',
    "b/package.json": '{ "name": "b" }',
  });
  const install = ChildProcess.make("pnpm", ["install", "--offline"], { cwd: root });
  expect(yield* Effect.flatMap(install, ({ exitCode }) => exitCode)).toBe(0);
  yield* fs.writeFileString(`${root}/package.json`, listing("a", "b"));
  return root;
});

/** The package managers that run pnpm, by the command each runs it with. */
const MANAGERS = [
  { name: "pnpm", manager: Pnpm.packageManager },
  { name: "vp", manager: VitePlus.pnpm },
];

/** Every way those run a tool: by what is on the `PATH`, and whether the Repo has Vite+. */
const ROUTES = [
  { by: "pnpm", manager: Pnpm.packageManager, path: withPnpm, vitePlus: false },
  { by: "a Repo's own vp", manager: VitePlus.pnpm, path: ownVp, vitePlus: true },
  { by: "the global vp", manager: VitePlus.pnpm, path: globalVp, vitePlus: true },
  { by: "vp without Vite+", manager: VitePlus.pnpm, path: withPnpm, vitePlus: false },
  { by: "vp without Vite+ or pnpm", manager: VitePlus.pnpm, path: globalVp, vitePlus: false },
];

/** Starts every process with `variables` over the environment the tests run in. */
const withEnv = (variables: Readonly<Record<string, string>>) => {
  const env = { ...Record.filter(process.env, Predicate.isNotUndefined), ...variables };
  return ChildProcessSpawner.ChildProcessSpawner.pipe(
    Effect.map(({ spawn }) =>
      ChildProcessSpawner.make((command) => spawn(ChildProcess.setEnv(command, env))),
    ),
    Layer.effect(ChildProcessSpawner.ChildProcessSpawner),
  );
};

/** Starts every process with a `PATH` of `folders` and the system's own. */
const onPath = (folders: ReadonlyArray<string>) =>
  withEnv({ PATH: [...folders, "/usr/bin", "/bin"].join(":") });

/** Gives a run a stderr that is kept in `text`. */
const stderrTo = (text: Ref.Ref<string>) =>
  Stdio.layerTest({
    stderr: () =>
      Sink.forEach((chunk) =>
        Ref.update(text, (before) =>
          before.concat(typeof chunk === "string" ? chunk : new TextDecoder().decode(chunk)),
        ),
      ),
  });

const inRepo = <A, E>(
  root: string,
  effect: Effect.Effect<A, E, Repo.Repo | PackageManager.PackageManager | Draft.Draft>,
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

/** A Repo in memory at `root`, with a package in each of `dirs`, absolute, on the paths `platform` gives. */
const inMemory = (options: {
  readonly platform: Layer.Layer<Path.Path>;
  readonly root: string;
  readonly dirs: ReadonlyArray<string>;
}) => {
  const { platform, root, dirs } = options;
  const disk = Path.Path.pipe(
    Effect.map((path) =>
      TestFileSystem.layer({
        files: Object.fromEntries(
          [root, ...dirs].map((dir) => [path.join(dir, "package.json"), "{}"]),
        ),
      }),
    ),
    Layer.unwrap,
  );
  const packageManager = Layer.mock(PackageManager.PackageManager, {
    name: "pnpm",
    patterns: Effect.succeed([]),
    packages: Effect.succeed([root, ...dirs]),
  });
  return Repo.layer.pipe(
    Layer.provide([packageManager, Layer.succeed(CliKit.Root, root)]),
    Layer.provideMerge(Layer.fresh(Draft.layerFileSystem)),
    Layer.provide(disk),
    Layer.provide(platform),
  );
};

layer(NodeServices.layer)("Repo", (it) => {
  it.effect("lists every package with every pattern that matches it, the root first", () =>
    Effect.gen(function* () {
      const { root, packages } = yield* inRepo(
        yield* fixture(yield* pnpmRepo),
        Effect.flatMap(Repo.Repo, ({ root, packages }) =>
          Effect.map(packages, (all) => ({ root, packages: all })),
        ),
      );
      expect(packages[0]).toMatchObject({
        manifest: { name: "root" },
        dir: { absolute: root, relative: "." },
        patterns: [],
      });
      const at = (relative: string) => ({ absolute: `${root}/${relative}`, relative });
      expect(
        Object.fromEntries(
          packages
            .slice(1)
            .map(({ manifest, dir, patterns }) => [manifest.name, { dir, patterns }]),
        ),
      ).toEqual({
        web: { dir: at("apps/web"), patterns: ["apps/*"] },
        "@acme/core": { dir: at("libs/core"), patterns: ["./libs/*", "./libs/**"] },
        "@acme/button": { dir: at("libs/ui/button"), patterns: ["./libs/**"] },
      });
    }),
  );

  describe.each([
    {
      paths: "POSIX",
      platform: NodePath.layerPosix,
      root: "/repo",
      dirs: ["/repo/apps/web", "/repo/libs/ui/button"],
      unlisted: "/repo/libs/ui/fresh",
    },
    {
      paths: "Windows",
      platform: NodePath.layerWin32,
      root: "C:\\repo",
      dirs: ["C:\\repo\\apps\\web", "C:\\repo\\libs\\ui\\button"],
      unlisted: "C:\\repo\\libs\\ui\\fresh",
    },
  ])("on $paths paths", ({ unlisted, ...options }) => {
    it.effect("gives where each package is from the root, with /", () =>
      Effect.gen(function* () {
        const { root, dirs } = options;
        const found = (yield* (yield* Repo.Repo).packages).map(({ dir }) => dir);
        expect(found).toEqual([
          { absolute: root, relative: "." },
          { absolute: dirs[0], relative: "apps/web" },
          { absolute: dirs[1], relative: "libs/ui/button" },
        ]);
      }).pipe(Effect.provide(inMemory(options))),
    );

    it.effect("gives where a package is that isn't there to read", () =>
      Effect.gen(function* () {
        const { dirOf } = yield* Repo.Repo;
        expect(dirOf(unlisted)).toEqual({ absolute: unlisted, relative: "libs/ui/fresh" });
      }).pipe(Effect.provide(inMemory(options))),
    );
  });

  it.effect("reads a package the run has just created, which isn't listed yet", () =>
    Effect.gen(function* () {
      yield* inRepo(
        yield* fixture(yield* pnpmRepo),
        Effect.gen(function* () {
          const repo = yield* Repo.Repo;
          const draft = yield* Draft.Draft;
          const absolute = `${repo.root}/libs/fresh`;
          yield* draft.writeFileString(`${absolute}/package.json`, '{ "name": "@acme/fresh" }');
          const listed = (yield* repo.packages).map(({ dir }) => dir.absolute);
          expect(listed).not.toContain(absolute);
          expect(yield* repo.at(absolute)).toEqual({
            dir: { absolute, relative: "libs/fresh" },
            patterns: ["./libs/*", "./libs/**"],
            json: { name: "@acme/fresh" },
            manifest: { name: "@acme/fresh" },
          });
        }),
      );
    }),
  );

  it.effect("refuses to read a package where there is none", () =>
    Effect.gen(function* () {
      const { root, at } = yield* Repo.Repo;
      const error = yield* Effect.flip(at(`${root}/apps/none`));
      expect(error).toMatchObject({
        _tag: "PlatformError",
        reason: { _tag: "NotFound", pathOrDescriptor: "/repo/apps/none/package.json" },
      });
    }).pipe(Effect.provide(inMemory({ platform: NodePath.layerPosix, root: "/repo", dirs: [] }))),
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
      const deno: PackageManager.Definition = {
        name: "deno",
        files: ["deno.lock"],
        layer: Layer.mock(PackageManager.PackageManager, { name: "deno" }),
      };
      const root = yield* fixture({ "deno.lock": "" });
      const context = yield* Toolchain.layer({
        packageManagers: [Pnpm.packageManager, deno],
      }).pipe(Layer.provide(Layer.succeed(CliKit.Root, root)), Layer.build);
      expect(Context.get(context, PackageManager.PackageManager).name).toBe("deno");
    }),
  );

  it.effect("finds the tools of its own Repo in a program that has another's", () =>
    Effect.gen(function* () {
      const outer = yield* fixture(yield* pnpmRepo);
      const inner = yield* fixture({ ...(yield* pnpmRepo), "node_modules/.bin/tsc": "" });
      const installed = PackageManager.PackageManager.use(({ isInstalled }) => isInstalled("tsc"));
      const both = Effect.all([installed, Effect.provide(installed, toolsAt(inner))]);
      expect(yield* Effect.provide(both, toolsAt(outer))).toEqual([false, true]);
    }),
  );

  describe("pnpm, with Vite+ and without", () => {
    it.effect.each(MANAGERS)("$name lists the same packages", ({ manager }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const root = yield* fs.realPath(yield* fixture(yield* pnpmRepo));
        const { packages } = yield* managerAt(root, manager);
        const listed = (yield* packages).map((dir) => dir.slice(root.length)).sort();
        expect(listed).toEqual(["", "/apps/web", "/libs/core", "/libs/ui/button"]);
      }),
    );

    it.effect.each(MANAGERS)(
      "$name names the signal that stopped an install",
      ({ name, manager }) =>
        Effect.gen(function* () {
          const root = yield* fixture({
            "package.json": JSON.stringify({
              name: "root",
              private: true,
              devEngines: yield* devEngines,
              // The parent of the shell a script runs in is pnpm.
              scripts: { preinstall: "kill -KILL $PPID" },
            }),
            "pnpm-workspace.yaml": "packages: []\n",
          });
          const { install } = yield* managerAt(root, manager);
          expect(yield* Effect.flip(install)).toMatchObject({
            _tag: "ProcessKilled",
            command: `${name} install`,
            signal: "SIGKILL",
          });
        }),
    );

    it.effect.each(MANAGERS)(
      "$name installs what a package.json has gained, in CI too",
      ({ manager }) =>
        Effect.gen(function* () {
          const fs = yield* FileSystem.FileSystem;
          const root = yield* behindItsManifest;
          const { install } = yield* managerAt(root, manager).pipe(
            Effect.provide(withEnv({ CI: "true" })),
          );
          yield* install;
          expect(yield* fs.exists(`${root}/node_modules/b`)).toBe(true);
          expect(yield* fs.readFileString(`${root}/pnpm-lock.yaml`)).toContain("link:b");
        }),
    );

    it.effect.each(["", "# nothing yet\n", "packages:\n"])(
      "has no patterns in a workspace file holding %j",
      (text) =>
        Effect.gen(function* () {
          const { patterns } = yield* managerAt("/repo", Pnpm.packageManager);
          const files = { "/repo/pnpm-workspace.yaml": text };
          expect(yield* patterns.pipe(InMemory.withFiles(files))).toEqual([]);
        }),
    );

    it.effect("refuses a workspace file that lists no patterns, naming it", () =>
      Effect.gen(function* () {
        const files = { "/repo/pnpm-workspace.yaml": "packages: 1\n" };
        const { patterns } = yield* managerAt("/repo", Pnpm.packageManager);
        const error = yield* patterns.pipe(Effect.flip, InMemory.withFiles(files));
        expect(error).toMatchObject({
          _tag: "InvalidWorkspace",
          path: "/repo/pnpm-workspace.yaml",
        });
      }),
    );
  });

  describe.each(ROUTES)("a tool run by $by", ({ manager, path, vitePlus }) => {
    /** Runs `hello` in the Repo at `root`, with only this route's programs on the `PATH`. */
    const hello = Effect.fnUntraced(function* (root: string, ...args: ReadonlyArray<string>) {
      const { exec } = yield* managerAt(root, manager).pipe(Effect.provide(onPath(yield* path)));
      return yield* exec(["hello", ...args]);
    });

    it.effect("gets its arguments, and gives its output and exit code, with no warning", () =>
      Effect.gen(function* () {
        const root = yield* fixture(yield* pnpmRepo);
        yield* addTool(root, { script: 'echo "ran with $*"\nexit 3', vitePlus });
        const stderr = yield* Ref.make("");
        const ran = yield* hello(root, "-p", "a b").pipe(Effect.provide(stderrTo(stderr)));
        expect(ran).toEqual({ output: "ran with -p a b\n", exitCode: 3 });
        expect(yield* Ref.get(stderr)).toBe("");
      }),
    );

    it.effect("is named with the signal that stopped it", () =>
      Effect.gen(function* () {
        const root = yield* fixture(yield* pnpmRepo);
        yield* addTool(root, { script: "kill -KILL $$", vitePlus });
        const error = yield* Effect.flip(hello(root));
        expect(error).toMatchObject({ _tag: "ProcessKilled", signal: "SIGKILL" });
      }),
    );

    it.effect("installs nothing a package.json has gained since the last install", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const root = yield* behindItsManifest;
        yield* addTool(root, { script: "echo ran", vitePlus });
        expect(yield* hello(root)).toEqual({ output: "ran\n", exitCode: 0 });
        expect(yield* fs.exists(`${root}/node_modules/b`)).toBe(false);
      }),
    );
  });

  it.effect("says pnpm isn't on the PATH, when it runs a tool by pnpm alone", () =>
    Effect.gen(function* () {
      const root = yield* fixture(yield* pnpmRepo);
      const error = yield* managerAt(root, Pnpm.packageManager).pipe(
        Effect.flatMap(({ exec }) => exec(["hello"])),
        Effect.flip,
        Effect.provide(onPath(yield* globalVp)),
      );
      expect(error).toMatchObject({ _tag: "ProcessNotStarted", notOnPath: "pnpm" });
    }),
  );

  describe("pnpm's catalogs", () => {
    const file = "/repo/pnpm-workspace.yaml";
    const catalogsIn = (files: Readonly<Record<string, string>>) =>
      Effect.flatMap(managerAt("/repo", Pnpm.packageManager), ({ catalogs }) =>
        catalogs.pipe(InMemory.withFiles(files)),
      );

    it.effect("are those of the workspace file, the unnamed one as default", () =>
      Effect.gen(function* () {
        const text = "catalog:\n  zod: 4.0.0\ncatalogs:\n  peers:\n    effect: ~4.2.1\n";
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

    it.effect.each(["catalogs: 1\n", "catalogs:\n  empty:\n"])(
      "are refused when pnpm couldn't read them, naming the file, as for %j",
      (text) =>
        Effect.gen(function* () {
          const error = yield* Effect.flip(catalogsIn({ [file]: text }));
          expect(error).toMatchObject({ _tag: "InvalidWorkspace", path: file });
        }),
    );
  });

  describe("pnpm's overrides", () => {
    const file = "/repo/pnpm-workspace.yaml";
    const overridesIn = (files: Readonly<Record<string, string>>) =>
      Effect.flatMap(managerAt("/repo", Pnpm.packageManager), ({ overrides }) =>
        overrides.pipe(InMemory.withFiles(files)),
      );

    it.effect("are those of the workspace file", () =>
      Effect.gen(function* () {
        expect(yield* overridesIn({ [file]: "overrides:\n  vite@*: 8.0.0\n" })).toEqual({
          file,
          entries: { "vite@*": "8.0.0" },
        });
      }),
    );

    /** What `forces`, in an override for `key`, comes to in a Repo whose root is `root`. */
    const forced = (options: {
      readonly key?: string;
      readonly forces: string;
      readonly root?: PackageJson.PackageJson;
    }) => {
      const { key = "vite", forces, root = {} } = options;
      const workspace = {
        catalog: { vite: "8.0.0", core: "1.0.0", "@acme/ui": "3.0.0" },
        catalogs: { tooling: { vite: "npm:core@8.4.2" } },
        overrides: { [key]: forces },
      };
      return overridesIn({
        // JSON is YAML too.
        [file]: JSON.stringify(workspace),
        "/repo/package.json": JSON.stringify(root),
      }).pipe(Effect.map(({ entries }) => entries[key]));
    };

    it.effect.each([
      { forces: "npm:core@8.4.2", comesTo: "npm:core@8.4.2" },
      { forces: "catalog:", comesTo: "8.0.0" },
      { forces: "catalog:default", comesTo: "8.0.0" },
      { forces: "catalog:tooling", comesTo: "npm:core@8.4.2" },
      { forces: "catalog: tooling ", comesTo: "npm:core@8.4.2" },
    ])("come to $comesTo when they force $forces", ({ forces, comesTo }) =>
      Effect.gen(function* () {
        expect(yield* forced({ forces })).toBe(comesTo);
      }),
    );

    it.effect("come to the root's specifier for a dependency they name", () =>
      Effect.gen(function* () {
        const root = { devDependencies: { core: "2.0.0" } };
        expect(yield* forced({ forces: "$core", root })).toBe("2.0.0");
      }),
    );

    it.effect.each([
      { key: "vite@*", comesTo: "8.0.0" },
      { key: "vite@^7 || >8", comesTo: "8.0.0" },
      { key: "other@>1>vite@7", comesTo: "8.0.0" },
      { key: "vite@7>@acme/ui@2", comesTo: "3.0.0" },
    ])("read a catalog for the package overridden: $key", ({ key, comesTo }) =>
      Effect.gen(function* () {
        expect(yield* forced({ key, forces: "catalog:" })).toBe(comesTo);
      }),
    );

    it.effect.each([
      { forces: "catalog:other", root: {} },
      { forces: "$core", root: {} },
      { forces: "$core", root: { peerDependencies: { core: "1.0.0" } } },
    ])("leave out one that names what isn't there: $forces with $root", (options) =>
      Effect.gen(function* () {
        expect(yield* forced(options)).toBeUndefined();
      }),
    );

    it.effect.each([{}, { [file]: "overrides:\n" }])("have no entries in %j", (files) =>
      Effect.gen(function* () {
        expect(yield* overridesIn(files)).toEqual({ file, entries: {} });
      }),
    );
  });

  describe("resolves as pnpm does", () => {
    /** What `overrides` come to by CliKit, and by the lockfile the real pnpm writes for the same Repo. */
    const resolvedBoth = Effect.fnUntraced(function* (options: {
      readonly root?: PackageJson.PackageJson;
      readonly overrides: Readonly<Record<string, string>>;
    }) {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fixture({
        "package.json": JSON.stringify({
          name: "root",
          private: true,
          devEngines: yield* devEngines,
          ...options.root,
        }),
        // JSON is YAML too.
        "pnpm-workspace.yaml": JSON.stringify({
          packages: [],
          catalog: { vite: "8.0.0", core: "1.0.0" },
          catalogs: { tooling: { vite: "8.1.0" } },
          overrides: options.overrides,
        }),
      });
      const { overrides } = yield* managerAt(root, Pnpm.packageManager);
      const { entries } = yield* overrides.pipe(Effect.provide(Layer.fresh(Draft.layerFileSystem)));
      const install = ["install", "--lockfile-only", "--offline"];
      const ran = yield* ChildProcess.make("pnpm", install, { cwd: root });
      expect(yield* ran.exitCode).toBe(0);
      const locked = yield* Effect.fromResult(
        Yaml.parse(yield* fs.readFileString(`${root}/pnpm-lock.yaml`)),
      ).pipe(Effect.flatMap(Schema.decodeUnknownEffect(Lockfile)));
      return { entries, locked: locked.overrides };
    });

    // Every dependency is a link, so pnpm resolves them with no registry.
    it.effect.each<{
      readonly names: string;
      readonly root: PackageJson.PackageJson;
      readonly overrides?: Readonly<Record<string, string>>;
    }>([
      {
        names: "a dependency the root lists in every field",
        root: {
          dependencies: { core: "link:./dependency" },
          devDependencies: { core: "link:./dev" },
          optionalDependencies: { core: "link:./optional" },
        },
      },
      {
        names: "a dependency the root lists in two",
        root: {
          dependencies: { core: "link:./dependency" },
          devDependencies: { core: "link:./dev" },
        },
      },
      {
        names: "a dependency the root has from a catalog",
        root: { devDependencies: { core: "catalog:" } },
        // Keeps `core` itself off the registry; `$core` reads the root's specifier, never this.
        overrides: { core: "link:./core" },
      },
    ])("an override that names $names", ({ root, overrides }) =>
      Effect.gen(function* () {
        const { entries, locked } = yield* resolvedBoth({
          root,
          overrides: { ...overrides, vite: "$core" },
        });
        expect(entries).toEqual(locked);
      }),
    );

    it.effect.each([
      { key: "other@>1>vite@7", forces: "catalog:tooling" },
      { key: "vite", forces: "catalog: tooling " },
      { key: "vite@*", forces: "catalog: " },
    ])("an override of $key with '$forces'", ({ key, forces }) =>
      Effect.gen(function* () {
        const { entries, locked } = yield* resolvedBoth({ overrides: { [key]: forces } });
        expect(entries).toEqual(locked);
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
        return Context.get(context, Formatter.Formatter).name;
      });
      expect(yield* formatterIn(yield* pnpmRepo)).toEqual(Option.none());
      expect(
        yield* formatterIn({ ...(yield* pnpmRepo), "node_modules/vite-plus/package.json": "{}" }),
      ).toEqual(Option.some("vp fmt"));
    }),
  );

  it.effect("formats nothing in a Repo with no formatter the CLI supports", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const root = yield* fixture({ ...(yield* pnpmRepo), "a.ts": "const  a=1" });
      const file = `${root}/a.ts`;
      yield* Formatter.Formatter.use(({ format }) => format([file])).pipe(
        Effect.provide(toolsAt(root)),
      );
      expect(yield* fs.readFileString(file)).toBe("const  a=1");
    }),
  );

  it.effect("formats with vp when the Repo's config ignores every file given", () =>
    Effect.gen(function* () {
      const root = yield* fixture({
        "package.json": '{ "name": "root", "private": true }',
        "vite.config.ts": 'export default { fmt: { ignorePatterns: ["**/*.md"] } };\n',
        "A.md": "# A\n",
      });
      const exit = yield* Formatter.Formatter.use(({ format }) => format(["A.md"])).pipe(
        Effect.provide(
          VitePlus.formatter.layer.pipe(Layer.provide(Layer.succeed(CliKit.Root, root))),
          { local: true },
        ),
        Effect.exit,
      );
      expect(exit._tag).toBe("Success");
    }),
  );

  it.effect.each(PackageJson.DependencyField.literals)(
    "says whether vp run orders a build by %s, which it can't through a cycle",
    (field) =>
      Effect.gen(function* () {
        const listing = (name: string, other: string) =>
          JSON.stringify({
            name,
            scripts: { build: "node --version" },
            [field]: { [other]: "workspace:*" },
          });
        const root = yield* fixture({
          ...(yield* pnpmRepo),
          "libs/a/package.json": listing("a", "b"),
          "libs/b/package.json": listing("b", "a"),
        });
        const ran = yield* ChildProcess.make("vp", ["run", "-r", "build"], { cwd: root });
        const { exitCode, output } = yield* Effect.all(
          {
            exitCode: ran.exitCode,
            output: ran.all.pipe(Stream.decodeText(), Stream.mkString),
          },
          { concurrency: "unbounded" },
        );
        const isOrder = VitePlus.buildOrderFields.includes(field);
        expect({ exitCode, cycle: output.includes("Cycle dependency detected") }).toEqual({
          exitCode: isOrder ? 1 : 0,
          cycle: isOrder,
        });
      }),
  );

  it.effect.each([
    { tool: "tsc", installed: true },
    { tool: "tsrs", installed: false },
    // On the PATH the tests run with, which isn't enough.
    { tool: "node", installed: false },
  ])("says whether $tool is installed at the root: $installed", ({ tool, installed }) =>
    Effect.gen(function* () {
      const root = yield* fixture({ ...(yield* pnpmRepo), "node_modules/.bin/tsc": "" });
      const { isInstalled } = yield* managerAt(root, Pnpm.packageManager);
      expect(yield* isInstalled(tool)).toBe(installed);
    }),
  );
});
