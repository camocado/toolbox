/**
 * The package rules below `rk`, for what a run of it can't show cheaply: a
 * rule's table of Repos, layouts a command test would need a Repo built for
 * each, paths under Windows, key order and a generated file's text. A behaviour
 * `rk` shows is tested in `commands.test.ts`, with the words a person reads;
 * here a Finding is checked by its value.
 */
import { describe, expect, it } from "@effect/vitest";
import * as NodePath from "@effect/platform-node/NodePath";
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import type * as Schema from "effect/Schema";
import * as Findings from "@camocado/clikit/Findings";
import * as RepoFiles from "./utils/repoFiles.ts";
import * as TestRepo from "./utils/testRepo.ts";
import { SETTINGS } from "./utils/testSettings.ts";
import * as PackageRules from "#src/repo/PackageRules";

const win32 = Path.Path.pipe(Effect.provide(NodePath.layerWin32), Effect.runSync);

const run = <A>(effect: Effect.Effect<A, never, Path.Path>) =>
  Effect.runSync(effect.pipe(Effect.provide(Path.layer)));

/** The Findings of `repo` that need a decision. */
const decisionsIn = (repo: RepoFiles.RepoFiles) =>
  findingsOf(repo).filter(({ fix }) => fix._tag !== "Automatic");

/** A file a check would write: whether it creates or updates it, and its text. */
interface Written {
  readonly _tag: "Create" | "Update";
  readonly path: string;
  readonly contents: string;
}

/** What a check of `repo` writes and reports. Paths are absolute. */
const check = (repo: RepoFiles.RepoFiles, settings = SETTINGS) =>
  Effect.gen(function* () {
    const findings = yield* Findings.make;
    yield* PackageRules.check().pipe(Effect.provideService(Findings.Findings, findings));
    const { changes, contents } = yield* RepoFiles.commit;
    const writes = changes.map((change): Written => {
      if (change._tag !== "Create" && change._tag !== "Update") {
        throw new Error(`a check never makes a ${change._tag}`);
      }
      return { ...change, contents: contents.get(change.path) ?? "" };
    });
    return { writes, findings: yield* findings.reported };
  }).pipe(RepoFiles.inRepo(repo, settings), Effect.orDie);

/** What `check` gives a Repo with nothing out of place. */
const NOTHING = { writes: [], findings: [] };

const findingsOf = (repo: RepoFiles.RepoFiles) =>
  run(check(repo)).findings.map((finding) => ({
    ...finding,
    location: RepoFiles.fromRoot(finding.location),
  }));

const writes = (repo: RepoFiles.RepoFiles) =>
  run(check(repo)).writes.map((write) => ({ ...write, path: RepoFiles.fromRoot(write.path) }));

const editedManifest = (repo: RepoFiles.RepoFiles, dir: string) => {
  const edit = writes(repo).find((e) => e.path === `${dir}/package.json`);
  return edit === undefined ? undefined : JSON.parse(edit.contents);
};

describe("PackageRules.check", () => {
  it("reports nothing about a dependency on a package with neither exports nor bin", () => {
    const repo = RepoFiles.repoOf({
      "packages/a/package.json": {
        name: "@repo/a",
        private: true,
        dependencies: { "@repo/notes": "workspace:*" },
        devDependencies: { "@repo/docs": "workspace:*" },
      },
      "packages/docs/package.json": { name: "@repo/docs", private: true },
      "libs/notes/package.json": { name: "@repo/notes", private: true },
    });
    expect(run(check(repo))).toEqual(NOTHING);
  });

  it("counts the packages under packages/, grouped ones too, and not an app or the root", () => {
    const repo = RepoFiles.repoOf({
      "packages/a/package.json": { name: "@repo/a", private: true },
      "packages/tooling/b/package.json": { name: "@repo/b", private: true },
      "apps/web/package.json": { name: "@repo/web", private: true },
    });
    const checked = PackageRules.check().pipe(
      Effect.provideServiceEffect(Findings.Findings, Findings.make),
      RepoFiles.inRepo(repo, SETTINGS),
      Effect.orDie,
    );
    expect(run(checked)).toEqual({ packages: 2, relinks: false });
  });

  it("leaves a package outside packages/ and apps/ alone: no Finding, and nothing fixed", () => {
    // Under packages/, each of these would be fixed or reported.
    const repo = RepoFiles.repoOf({
      "libs/ui/package.json": {
        name: "@repo/ui",
        exports: { "./*": "./src/*.ts" },
        publishConfig: { access: "public" },
        dependencies: { "@repo/gone": "workspace:*" },
      },
      "libs/ui/src/index.ts": "export {};\n",
    });
    expect(run(check(repo))).toEqual(NOTHING);
  });

  describe("packages that share a name", () => {
    const shares = (location: string, others: string) => ({
      location,
      problem: `shares the name @repo/web with ${others}`,
      fix: Findings.manual("rename all but one of them"),
    });
    const web = { name: "@repo/web", private: true };

    it("are all reported when three do, each naming the other two", () => {
      const repo = RepoFiles.repoOf({
        "packages/web/package.json": web,
        "packages/tooling/web/package.json": web,
        "packages/ui/web/package.json": web,
      });
      expect(findingsOf(repo)).toEqual([
        shares("packages/web/package.json", "packages/tooling/web and packages/ui/web"),
        shares("packages/tooling/web/package.json", "packages/web and packages/ui/web"),
        shares("packages/ui/web/package.json", "packages/web and packages/tooling/web"),
      ]);
    });

    it("are reported wherever they are: the root, a group folder, and outside packages/ and apps/", () => {
      const grouped = "packages/tooling/web";
      const repo = RepoFiles.repoOf({
        "package.json": web,
        [`${grouped}/package.json`]: web,
        "libs/web/package.json": web,
      });
      expect(findingsOf(repo)).toEqual([
        shares("package.json", `${grouped} and libs/web`),
        shares(`${grouped}/package.json`, "the root and libs/web"),
        shares("libs/web/package.json", `the root and ${grouped}`),
      ]);
    });

    it("aren't those with no name", () => {
      const repo = RepoFiles.repoOf({
        "packages/a/package.json": { private: true },
        "packages/b/package.json": { private: true },
      });
      expect(run(check(repo))).toEqual(NOTHING);
    });
  });

  describe("the peers catalog", () => {
    const workspace = (...lines: ReadonlyArray<string>) =>
      RepoFiles.repoOf({
        "pnpm-workspace.yaml": ["packages:", "  - packages/*", ...lines, ""].join("\n"),
      });
    /** A Repo whose Libraries accept `range` of effect, and which installs `version`. */
    const effectAt = ({ range, version }: { readonly range: string; readonly version: string }) =>
      workspace(
        "catalogs:",
        "  effect:",
        `    effect: ${JSON.stringify(version)}`,
        "  peers:",
        `    effect: ${JSON.stringify(range)}`,
      );
    const disallows = (options: {
      readonly range: string;
      readonly version: string;
      readonly catalog: string;
    }) => ({
      location: "pnpm-workspace.yaml",
      problem: `the peers catalog has effect at ${options.range}, which doesn't allow ${options.version}, its version in ${options.catalog}`,
      fix: Findings.manual("widen or raise the range in peers, or change the version"),
    });

    it.each([
      ["~4.2.1", "4.3.0"],
      ["~4.2.1", "4.2.0"],
      ["~4.2.1", "4.2.5-beta.1"],
    ])("at %s doesn't allow %s", (range, version) => {
      expect(findingsOf(effectAt({ range, version }))).toEqual([
        disallows({ range, version, catalog: "the effect catalog" }),
      ]);
    });

    it.each([
      ["~4.2.1", "4.2.1"],
      ["~4.2.1", "4.2.5"],
      ["^4.2.1 || ^5.0.0", "5.1.0"],
    ])("at %s allows %s", (range, version) => {
      expect(run(check(effectAt({ range, version })))).toEqual(NOTHING);
    });

    it("is reported once, as that, when its entry isn't a range", () => {
      const repo = workspace(
        "catalog:",
        "  effect: 4.2.1",
        "catalogs:",
        "  effect:",
        "    effect: 4.3.0",
        "  peers:",
        "    effect: latest",
      );
      expect(findingsOf(repo)).toEqual([
        {
          location: "pnpm-workspace.yaml",
          problem:
            "the peers catalog has effect at latest, which isn't a version range rk can read",
          fix: Findings.manual("write it as a range, such as ~1.2.3"),
        },
      ]);
    });

    it("is held to every other catalog, the default one included", () => {
      const repo = workspace(
        "catalog:",
        "  effect: 4.3.0",
        "catalogs:",
        "  next:",
        "    effect: 5.0.0",
        "  now:",
        "    effect: 4.2.1",
        "  peers:",
        "    effect: ~4.2.1",
      );
      expect(findingsOf(repo)).toEqual([
        disallows({ range: "~4.2.1", version: "4.3.0", catalog: "the default catalog" }),
        disallows({ range: "~4.2.1", version: "5.0.0", catalog: "the next catalog" }),
      ]);
    });

    it.each([
      ["there is none", ["catalogs:", "  effect:", "    effect: 4.3.0"]],
      [
        "no other catalog has its entry",
        ["catalogs:", "  effect:", "    vitest: 5.1.0", "  peers:", "    effect: ~4.2.1"],
      ],
      [
        "the other catalog's entry isn't one version",
        ["catalogs:", "  tooling:", "    vite: npm:other@8.0.0", "  peers:", "    vite: ^8.0.0"],
      ],
      ["the catalogs are empty", ["catalog:", "catalogs:"]],
    ])("has nothing to report when %s", (_when, lines) => {
      expect(run(check(workspace(...lines)))).toEqual(NOTHING);
    });
  });

  describe("the override of vite, in a Repo that tests with @effect/vitest under Vite+", () => {
    const CORE = "npm:@voidzero-dev/vite-plus-core@8.4.2000";
    /** A Repo with `workspace` in its workspace file, and what its root and a package list. */
    const testing = (options: {
      readonly workspace: ReadonlyArray<string>;
      readonly root?: Schema.JsonObject;
      readonly tests?: Schema.JsonObject;
    }) => {
      const {
        workspace,
        root = { "vite-plus": "1.10.0" },
        tests = { "@effect/vitest": "4.2.1" },
      } = options;
      return RepoFiles.repoOf({
        "pnpm-workspace.yaml": [...workspace, ""].join("\n"),
        "package.json": { ...RepoFiles.ROOT_MANIFEST, devDependencies: root },
        "packages/a/package.json": { name: "@repo/a", private: true, devDependencies: tests },
      });
    };

    it.each([
      ["there is none", ["packages:", "  - packages/*"]],
      ["it is another Vite", ["overrides:", "  vite: 8.0.0"]],
      ["it is for one package alone", ["overrides:", `  "other>vite": ${CORE}`]],
      [
        "its catalog has another Vite",
        ["catalog:", "  vite: 8.0.0", "overrides:", '  vite: "catalog:"'],
      ],
    ])("is reported when %s, and not written", (_when, workspace) => {
      const repo = testing({ workspace });
      expect(findingsOf(repo)).toEqual([
        {
          location: "pnpm-workspace.yaml",
          problem:
            "vite isn't overridden with Vite+'s core, so @effect/vitest gets a vitest apart from the one vp test runs, and tests that share a layer fail",
          fix: Findings.manual(
            'add "vite@*": "npm:@voidzero-dev/vite-plus-core@<version>" to overrides, at the version vite-plus depends on, and install',
          ),
        },
      ]);
      expect(writes(repo)).toEqual([]);
    });

    it.each([
      { how: "names the core", workspace: ["overrides:", `  vite@*: ${CORE}`], root: {} },
      {
        how: "names a catalog that has it",
        workspace: [
          "catalogs:",
          "  tooling:",
          `    vite: ${CORE}`,
          "overrides:",
          '  vite: "catalog:tooling"',
        ],
        root: {},
      },
      {
        how: "names the root's own",
        workspace: ["overrides:", "  vite: $vite"],
        root: { vite: CORE },
      },
    ])("is accepted when it $how", ({ workspace, root }) => {
      const repo = testing({ workspace, root: { "vite-plus": "1.10.0", ...root } });
      expect(run(check(repo))).toEqual(NOTHING);
    });

    it.each([
      { without: "Vite+", lists: { root: {} } },
      { without: "@effect/vitest", lists: { tests: {} } },
    ])("isn't needed without $without", ({ lists }) => {
      expect(run(check(testing({ workspace: [], ...lists })))).toEqual(NOTHING);
    });
  });

  describe("an app, a package under apps/", () => {
    const manifest = "apps/web/package.json";
    const notPrivate = {
      location: manifest,
      problem: "an app isn't private",
      fix: Findings.manual('set "private": true, since an app is deployed, never published'),
    };
    const hasExports = {
      location: manifest,
      problem: "an app has exports, but nothing may depend on an app",
      fix: Findings.manual(
        "move what others import into a package under packages/, and delete exports",
      ),
    };
    const dependsOnApp = (location: string, field: string) => ({
      location,
      problem: `${field} has @repo/web, an app, which nothing may depend on`,
      fix: Findings.manual("move what it uses into a package under packages/, and depend on that"),
    });

    it("gets no license, stub or publish field when it isn't private, as a CLI would", () => {
      const repo = RepoFiles.repoOf({
        "package.json": { ...RepoFiles.ROOT_MANIFEST, license: "MIT" },
        LICENSE: "MIT License",
        [manifest]: { name: "@repo/web", bin: { web: "./src/bin.ts" } },
      });
      expect(findingsOf(repo)).toEqual([notPrivate]);
      expect(writes(repo)).toEqual([]);
    });

    it("is one at any depth under apps/", () => {
      const repo = RepoFiles.repoOf({ "apps/shop/web/package.json": { name: "@repo/web" } });
      expect(findingsOf(repo)).toEqual([{ ...notPrivate, location: "apps/shop/web/package.json" }]);
    });

    it("is held to no other rule of a package: a bin, publish fields, its scope and what it lists", () => {
      const repo = RepoFiles.repoOf({
        [manifest]: {
          name: "web",
          private: true,
          bin: { web: "./src/bin.ts" },
          publishConfig: { access: "public" },
          dependencies: { "@repo/core": "workspace:*", "@repo/gone": "workspace:*" },
        },
        "apps/web/tsconfig.build.json": "{}",
        "packages/core/package.json": { name: "@repo/core", private: true },
      });
      expect(run(check(repo))).toEqual(NOTHING);
    });

    it("is reported wherever a package lists it, in each field", () => {
      const workspace = { "@repo/web": "workspace:*" };
      const repo = RepoFiles.repoOf({
        "package.json": { ...RepoFiles.ROOT_MANIFEST, devDependencies: workspace },
        [manifest]: { name: "@repo/web", private: true },
        "apps/admin/package.json": {
          name: "@repo/admin",
          private: true,
          peerDependencies: workspace,
        },
        "packages/a/package.json": {
          name: "@repo/a",
          private: true,
          dependencies: workspace,
          devDependencies: workspace,
        },
        "libs/ui/package.json": {
          name: "@repo/ui",
          private: true,
          optionalDependencies: workspace,
        },
      });
      const found = findingsOf(repo);
      const expected = [
        dependsOnApp("package.json", "devDependencies"),
        dependsOnApp("apps/admin/package.json", "peerDependencies"),
        dependsOnApp("packages/a/package.json", "dependencies"),
        dependsOnApp("packages/a/package.json", "devDependencies"),
        dependsOnApp("libs/ui/package.json", "optionalDependencies"),
      ];
      expect(found).toEqual(expect.arrayContaining(expected));
      expect(found).toHaveLength(expected.length);
      expect(writes(repo)).toEqual([]);
    });

    it("is reported once by a public package, which isn't told to make it public", () => {
      const repo = RepoFiles.withPackages(
        RepoFiles.publicPackage("packages/foo", { dependencies: { "@repo/web": "workspace:*" } }),
        privatePackage("apps/web", { name: "@repo/web" }),
      );
      expect(decisionsIn(repo)).toEqual([
        dependsOnApp("packages/foo/package.json", "dependencies"),
      ]);
    });

    it("has no build reference from a public package that depends on it", () => {
      const repo = RepoFiles.withPackages(
        RepoFiles.publicPackage("packages/foo", { dependencies: { "@acme/web": "workspace:*" } }),
        RepoFiles.publicPackage("apps/web"),
      );
      expect(JSON.stringify(writes(repo))).not.toContain("apps/web");
    });

    it("isn't reported for the same name from npm", () => {
      const repo = RepoFiles.repoOf({
        [manifest]: { name: "web", private: true },
        "packages/a/package.json": {
          name: "@repo/a",
          private: true,
          dependencies: { web: "^1.0.0" },
        },
      });
      expect(run(check(repo))).toEqual(NOTHING);
    });

    it("keeps a #src/* import of its own, such as one that reaches .tsx files", () => {
      const repo = RepoFiles.repoOf({
        [manifest]: { name: "@repo/web", private: true, imports: { "#src/*": "./src/*" } },
        "apps/web/src/App.tsx": "export {};\n",
      });
      expect(run(check(repo))).toEqual(NOTHING);
    });

    it("gains the #src/* import with exports too, which are still reported", () => {
      const repo = RepoFiles.repoOf({
        [manifest]: { name: "@repo/web", private: true, exports: RepoFiles.EXPORTS },
        "apps/web/src/index.ts": "export {};\n",
      });
      expect(editedManifest(repo, "apps/web")).toEqual({
        name: "@repo/web",
        private: true,
        exports: RepoFiles.EXPORTS,
        imports: { "#src/*": "./src/*.ts" },
      });
      expect(decisionsIn(repo)).toEqual([hasExports]);
    });

    it("gains the #src/* import its tests use when it has a src/ folder, beside its others", () => {
      const own = { "#fixtures/*": "./test/fixtures/*.ts" };
      const repo = RepoFiles.repoOf({
        [manifest]: { name: "@repo/web", private: true },
        "apps/web/src/main.ts": "export {};\n",
        "apps/admin/package.json": { name: "@repo/admin", private: true, imports: own },
        "apps/admin/src/main.ts": "export {};\n",
        "apps/static/package.json": { name: "@repo/static", private: true },
      });
      const source = { "#src/*": "./src/*.ts" };
      expect(editedManifest(repo, "apps/web")).toEqual({
        name: "@repo/web",
        private: true,
        imports: source,
      });
      expect(editedManifest(repo, "apps/admin").imports).toEqual({ ...own, ...source });
      expect(editedManifest(repo, "apps/static")).toBeUndefined();
      expect(findingsOf(repo).map(({ location, problem }) => ({ location, problem }))).toEqual(
        ["apps/web", "apps/admin"].map((dir) => ({
          location: `${dir}/package.json`,
          problem: "tests can't import its modules as #src/*",
        })),
      );
    });
  });

  it("writes references with / even under Windows paths", () => {
    const win = win32;
    const root = "C:\\repo";
    const manifests: Record<string, Schema.JsonObject> = {
      [root]: RepoFiles.ROOT_MANIFEST,
      [win.join(root, "packages\\foo")]: {
        name: "@acme/foo",
        dependencies: { "@acme/bar": "workspace:*" },
      },
      [win.join(root, "packages\\bar")]: { name: "@acme/bar" },
    };
    const repo: RepoFiles.RepoFiles = {
      root,
      files: Object.fromEntries(
        Object.entries(manifests).map(([dir, json]) => [
          win.join(dir, "package.json"),
          JSON.stringify(json),
        ]),
      ),
    };
    const { writes } = Effect.runSync(check(repo).pipe(Effect.provide(NodePath.layerWin32)));
    const buildConfig = writes.find(
      ({ path }) => path === win.join(root, "packages\\foo", "tsconfig.build.json"),
    );
    expect(buildConfig?.contents).toContain('{ "path": "../bar/tsconfig.build.json" }');
  });

  it("leads a Library's exports into src/ to dist/, each .ts module to its .js", () => {
    const repo = RepoFiles.withPackages(
      RepoFiles.publicPackage("packages/foo", {
        exports: {
          "./package.json": "./package.json",
          ".": "./src/index.ts",
          "./testing": { import: "./src/testing/index.ts" },
          "./*": "./src/*.ts",
          "./internal/*": null,
        },
      }),
    );
    expect(editedManifest(repo, "packages/foo")?.exports).toEqual({
      "./package.json": "./package.json",
      ".": "./dist/index.js",
      "./testing": { import: "./dist/testing/index.js" },
      "./*": "./dist/*.js",
      "./internal/*": null,
    });
  });

  it("leaves pnpm nothing to swap in from publishConfig, and packs what it would have", () => {
    const stale = RepoFiles.withPackages(
      RepoFiles.publicPackage("packages/foo", {
        publishConfig: {
          access: "public",
          tag: "next",
          exports: { ".": "./dist/index.js" },
          imports: {},
          bin: "./dist/bin.js",
          type: "commonjs",
          main: "./dist/index.cjs",
          types: "./dist/index.d.cts",
          os: ["linux"],
        },
        main: "./src/index.ts",
      }),
    );
    expect(editedManifest(stale, "packages/foo")).toMatchObject({
      type: "commonjs",
      main: "./dist/index.cjs",
      types: "./dist/index.d.cts",
      os: ["linux"],
    });
    expect(editedManifest(stale, "packages/foo")?.publishConfig).toEqual({
      access: "public",
      tag: "next",
    });
  });

  it.each([
    { what: "a path", exports: "./src/index.ts", root: "./dist/index.js" },
    {
      what: "a list",
      exports: ["./src/index.ts", "./src/other.ts"],
      root: ["./dist/index.js", "./dist/other.js"],
    },
    {
      what: "conditions",
      exports: { import: "./src/index.ts" },
      root: { import: "./dist/index.js" },
    },
  ])("keeps exports that are $what alone as those of the package's root", ({ exports, root }) => {
    const repo = RepoFiles.withPackages(RepoFiles.publicPackage("packages/foo", { exports }));
    expect(editedManifest(repo, "packages/foo").exports).toEqual({
      "./package.json": "./package.json",
      ".": root,
    });
  });

  it("adds a missing ./package.json export, first", () => {
    const repo = RepoFiles.withPackages(
      RepoFiles.publicPackage("packages/foo", { exports: { ".": "./src/index.ts" } }),
    );
    const manifest = editedManifest(repo, "packages/foo");
    expect(Object.keys(manifest?.exports)).toEqual(["./package.json", "."]);
  });

  it("leads a ./package.json export to the manifest, in the place it has", () => {
    const repo = RepoFiles.withPackages(
      RepoFiles.publicPackage("packages/foo", {
        exports: { ".": "./dist/index.js", "./package.json": null },
      }),
    );
    // As entries, since their order is part of what is kept.
    expect(Object.entries(editedManifest(repo, "packages/foo").exports)).toEqual([
      [".", "./dist/index.js"],
      ["./package.json", "./package.json"],
    ]);
  });

  it("merges the manifest fragment: fragment values win, files keeps package extras", () => {
    const repo = RepoFiles.withPackages(
      RepoFiles.publicPackage("packages/foo", {
        files: ["AGENTS.md", "dist/**/*.js"],
        scripts: { build: "echo hand-edited", test: "vitest" },
      }),
    );
    const manifest = editedManifest(repo, "packages/foo");
    expect(manifest?.scripts).toEqual({
      build: "(rm -rf ./dist && tsrs -b tsconfig.build.json)",
      test: "vitest",
      dev: "tsrs -b tsconfig.build.json --watch",
    });
    expect(manifest?.files).toEqual([
      "AGENTS.md",
      "dist/**/*.js",
      "src/**/*.ts",
      "dist/**/*.js.map",
      "dist/**/*.d.ts",
      "dist/**/*.d.ts.map",
    ]);
    expect(manifest?.publishConfig.access).toBe("public");
  });

  it("ignores key order, since the formatter sorts package.json", () => {
    // A CLI: its bin, and only its manifest to import, so no build config.
    const cli = (json: Schema.JsonObject) => ({
      ...RepoFiles.publicPackage("packages/foo", json),
      buildConfig: undefined,
    });
    const stale = RepoFiles.withPackages(
      cli({ bin: "./src/bin.ts", exports: { "./package.json": "./package.json" } }),
    );
    const synced = editedManifest(stale, "packages/foo");
    // The other files it wrote, such as the CLI's stub, as they are.
    const others = Object.fromEntries(
      writes(stale)
        .filter((write) => write.path !== "packages/foo/package.json")
        .map((write) => [RepoFiles.at(write.path), write.contents]),
    );
    const reversed = (value: unknown): unknown =>
      value !== null && typeof value === "object" && !Array.isArray(value)
        ? Object.fromEntries(
            Object.entries(value)
              .reverse()
              .map(([k, v]) => [k, reversed(v)]),
          )
        : value;
    const shuffled = RepoFiles.withPackages(cli(reversed(synced) as Schema.JsonObject));
    expect(run(check({ ...shuffled, files: { ...shuffled.files, ...others } }))).toEqual(NOTHING);
  });

  it("references the build config of each repo dep and peer dep, sorted, never dev deps", () => {
    const repo = RepoFiles.withPackages(
      RepoFiles.publicPackage("packages/foo", {
        dependencies: { "@acme/zed": "workspace:*", effect: "catalog:effect" },
        peerDependencies: { "@acme/bar": "workspace:*" },
        devDependencies: { "@acme/dev-only": "workspace:*" },
      }),
      RepoFiles.publicPackage("packages/zed"),
      RepoFiles.publicPackage("libs/bar"),
      RepoFiles.publicPackage("packages/dev-only"),
    );
    const edit = writes(repo).find((e) => e.path === "packages/foo/tsconfig.build.json");
    expect(edit?.contents).toBe(`{
  "extends": "./tsconfig.json",
  "include": ["src"],
  "compilerOptions": ${JSON.stringify(TestRepo.libraryCompilerOptions)},
  // generated by pkg check
  "references": [
    { "path": "../../libs/bar/tsconfig.build.json" },
    { "path": "../zed/tsconfig.build.json" }
  ]
}
`);
  });

  it("references each Library with a build, whatever its specifier, and no CLI", () => {
    const repo = RepoFiles.withPackages(
      RepoFiles.publicPackage("packages/foo", {
        dependencies: {
          "@acme/lib": "workspace:*",
          "@acme/linked": "link:../linked",
          "@acme/versioned": "^1.0.0",
          "@acme/tool": "workspace:*",
          "@acme/unbuilt": "workspace:*",
        },
      }),
      RepoFiles.publicPackage("packages/lib"),
      RepoFiles.publicPackage("packages/linked"),
      RepoFiles.publicPackage("packages/versioned"),
      {
        ...RepoFiles.publicPackage("packages/tool", {
          bin: "./src/bin.ts",
          exports: { "./package.json": "./package.json" },
        }),
        buildConfig: undefined,
      },
      { ...RepoFiles.publicPackage("libs/unbuilt"), buildConfig: undefined },
    );
    const written = writes(repo).find(({ path }) => path === "packages/foo/tsconfig.build.json");
    expect(written?.contents.match(/"path": "[^"]*"/g)).toEqual([
      '"path": "../lib/tsconfig.build.json"',
      '"path": "../linked/tsconfig.build.json"',
      '"path": "../versioned/tsconfig.build.json"',
    ]);
  });

  it("moves a CLI's dependency listed in both fields at the version pnpm installs", () => {
    const repo = RepoFiles.withPackages({
      ...RepoFiles.publicPackage("packages/tool", {
        bin: "./src/bin.ts",
        exports: { "./package.json": "./package.json" },
        dependencies: { yaml: "^2.0.0" },
        devDependencies: { yaml: "^1.0.0" },
      }),
      buildConfig: undefined,
    });
    expect(editedManifest(repo, "packages/tool").devDependencies).toMatchObject({ yaml: "^2.0.0" });
  });

  it("updates a manifest and a stale build config it changes", () => {
    const repo = RepoFiles.withPackages(
      RepoFiles.publicPackage("packages/foo", {
        exports: { "./Extra": "./src/Extra.ts" },
        dependencies: { "@acme/bar": "workspace:*" },
      }),
      RepoFiles.publicPackage("packages/bar"),
    );
    const kinds = new Map(writes(repo).map((step) => [step.path, step._tag]));
    expect(kinds.get("packages/foo/package.json")).toBe("Update");
    expect(kinds.get("packages/foo/tsconfig.build.json")).toBe("Update");
  });

  it("creates a missing build config from the fragment, even with nothing to reference", () => {
    const repo = RepoFiles.withPackages({
      ...RepoFiles.publicPackage("packages/foo"),
      buildConfig: undefined,
    });
    expect(writes(repo)).toContainEqual({
      _tag: "Create",
      path: "packages/foo/tsconfig.build.json",
      contents: `{
  "$schema": "https://json.schemastore.org/tsconfig",
  "extends": "./tsconfig.json",
  "include": [
    "src"
  ],
  "compilerOptions": {
    "composite": true,
    "noEmit": false,
    "rootDir": "src",
    "outDir": "dist",
    "declaration": true,
    "declarationMap": true,
    "stripInternal": true,
    "sourceMap": true,
    "inlineSourceMap": false,
    "emitDeclarationOnly": false,
    "tsBuildInfoFile": "dist/tsconfig.build.tsbuildinfo"
  },
  "references": []
}
`,
    });
  });

  const privatePackage = (
    dir: string,
    json: Schema.JsonObject = {},
    buildConfig?: string,
  ): RepoFiles.Package => ({
    dir,
    json: { name: `@repo/${RepoFiles.posix.basename(dir)}`, private: true, ...json },
    buildConfig,
  });

  it("references no private dependency's build config", () => {
    const repo = RepoFiles.withPackages(
      RepoFiles.publicPackage("packages/foo", { dependencies: { "@repo/secret": "workspace:*" } }),
      privatePackage("packages/secret"),
    );
    expect(writes(repo).map((e) => e.path)).not.toContain("packages/foo/tsconfig.build.json");
  });

  describe("a workspace: dependency on a name no package in the Repo has", () => {
    /** The findings about workspace dependencies that resolve to nothing. */
    const unresolved = (repo: RepoFiles.RepoFiles) =>
      findingsOf(repo).filter((finding) => finding.problem.includes("no package in the Repo"));

    it("names the package of the same name under another scope as the likely fix", () => {
      const repo = RepoFiles.withPackages(
        RepoFiles.publicPackage("packages/pkg-a"),
        RepoFiles.publicPackage("packages/pkg-b", {
          devDependencies: { "@camocado/pkg-a": "workspace:*" },
        }),
      );
      expect(unresolved(repo)).toEqual([
        {
          location: "packages/pkg-b/package.json",
          problem:
            "devDependencies has @camocado/pkg-a (workspace:*), but no package in the Repo is named that",
          fix: Findings.manual("did you mean @acme/pkg-a?"),
        },
      ]);
    });

    it("names every package of the same unscoped name, sorted, when there are several", () => {
      const repo = RepoFiles.withPackages(
        RepoFiles.publicPackage("packages/pkg-a"),
        privatePackage("libs/pkg-a", { name: "@libs/pkg-a" }),
        RepoFiles.publicPackage("packages/pkg-b", {
          dependencies: { "@camocado/pkg-a": "workspace:*" },
        }),
      );
      expect(unresolved(repo).map((finding) => finding.fix)).toEqual([
        Findings.manual("did you mean @acme/pkg-a or @libs/pkg-a?"),
      ]);
    });

    it("never suggests an app, which nothing may depend on", () => {
      const repo = RepoFiles.withPackages(
        privatePackage("apps/pkg-a", { name: "@apps/pkg-a" }),
        RepoFiles.publicPackage("packages/pkg-b", {
          dependencies: { "@camocado/pkg-a": "workspace:*" },
        }),
      );
      expect(unresolved(repo).map((finding) => finding.fix)).toEqual([
        Findings.manual("rename it or remove it"),
      ]);
    });

    it("says to rename or remove it when no package has that unscoped name", () => {
      const repo = RepoFiles.withPackages(
        RepoFiles.publicPackage("packages/pkg-b", {
          dependencies: { "@repo/gone": "workspace:^" },
        }),
      );
      expect(unresolved(repo)).toEqual([
        {
          location: "packages/pkg-b/package.json",
          problem:
            "dependencies has @repo/gone (workspace:^), but no package in the Repo is named that",
          fix: Findings.manual("rename it or remove it"),
        },
      ]);
    });

    it("checks all four dependency fields, naming each", () => {
      const repo = RepoFiles.withPackages(
        RepoFiles.publicPackage("packages/pkg-b", {
          dependencies: { "@repo/one": "workspace:*" },
          devDependencies: { "@repo/two": "workspace:*" },
          peerDependencies: { "@repo/three": "workspace:*" },
          optionalDependencies: { "@repo/four": "workspace:*" },
        }),
      );
      const missing = "but no package in the Repo is named that";
      expect(unresolved(repo).map((finding) => finding.problem)).toEqual([
        `dependencies has @repo/one (workspace:*), ${missing}`,
        `peerDependencies has @repo/three (workspace:*), ${missing}`,
        `devDependencies has @repo/two (workspace:*), ${missing}`,
        `optionalDependencies has @repo/four (workspace:*), ${missing}`,
      ]);
    });

    it("is checked on private packages and the root too", () => {
      const repo = RepoFiles.repoOf({
        "package.json": {
          ...RepoFiles.ROOT_MANIFEST,
          devDependencies: { "@acme/gone": "workspace:*" },
        },
        "packages/priv/package.json": {
          name: "@repo/priv",
          private: true,
          devDependencies: { "@repo/gone": "workspace:*" },
        },
      });
      expect(unresolved(repo).map((finding) => finding.location)).toEqual([
        "package.json",
        "packages/priv/package.json",
      ]);
    });

    it("never flags a dependency without the workspace: protocol, which may come from npm", () => {
      const repo = RepoFiles.withPackages(
        RepoFiles.publicPackage("packages/pkg-b", {
          dependencies: { "@acme/pkg-a": "^1.0.0", effect: "catalog:" },
        }),
      );
      expect(unresolved(repo)).toEqual([]);
    });

    it("gives nothing when every workspace dependency resolves", () => {
      const repo = RepoFiles.withPackages(
        RepoFiles.publicPackage("packages/pkg-a"),
        RepoFiles.publicPackage("packages/pkg-b", {
          devDependencies: { "@acme/pkg-a": "workspace:*" },
        }),
      );
      expect(unresolved(repo)).toEqual([]);
    });
  });

  it("gives every package with exports the #src/* import its tests use", () => {
    const exports = { ".": "./src/index.ts" };
    const repo = RepoFiles.withPackages(
      RepoFiles.publicPackage("packages/pub", { exports }),
      privatePackage("packages/priv", { exports }),
      privatePackage("packages/docs"),
    );
    expect(editedManifest(repo, "packages/pub").imports).toEqual({ "#src/*": "./src/*.ts" });
    expect(editedManifest(repo, "packages/priv").imports).toEqual({ "#src/*": "./src/*.ts" });
    expect(editedManifest(repo, "packages/docs")).toBeUndefined();
  });

  it("keeps a package's other imports, and the key order it has", () => {
    const imports = { "#fixtures/*": "./test/fixtures/*.ts" };
    const repo = RepoFiles.withPackages(privatePackage("packages/a", { exports: {}, imports }));
    const edited = editedManifest(repo, "packages/a");
    expect(edited.imports).toEqual({ ...imports, "#src/*": "./src/*.ts" });
    expect(Object.keys(edited)).toEqual(["name", "private", "exports", "imports"]);
  });

  it("adds #src/* once a public package gains exports, so a second check finds nothing", () => {
    const first = editedManifest(
      RepoFiles.withPackages(RepoFiles.publicPackage("packages/foo")),
      "packages/foo",
    );
    expect(first.imports).toEqual({ "#src/*": "./src/*.ts" });
    expect(
      run(check(RepoFiles.withPackages(RepoFiles.publicPackage("packages/foo", first)))),
    ).toEqual(NOTHING);
  });

  it("flags a private package's build config without touching it", () => {
    const repo = RepoFiles.withPackages(
      privatePackage("packages/old", {}, RepoFiles.ownBuildConfig),
    );
    expect(writes(repo)).toEqual([]);
    expect(findingsOf(repo)).toEqual([
      {
        location: "packages/old/tsconfig.build.json",
        problem: "private package has a build config",
        fix: Findings.manual("delete it, or make the package public"),
      },
    ]);
  });

  it("flags a public package named outside the scope, naming the rename to make by hand", () => {
    const findingFor = (name: string) => {
      const stray = RepoFiles.publicPackage("packages/foo", { name });
      const synced = RepoFiles.publicPackage(
        "packages/foo",
        editedManifest(RepoFiles.withPackages(stray), "packages/foo"),
      );
      return findingsOf(RepoFiles.withPackages(synced));
    };
    expect(findingFor("@acm/foo")).toEqual([
      {
        location: "packages/foo/package.json",
        problem:
          'public package @acm/foo has scope @acm, which does not match "publicScope": "@acme" in .rk/settings.json',
        fix: Findings.manual("rename it to @acme/foo"),
      },
    ]);
    expect(findingFor("foo")).toMatchObject([
      {
        problem:
          'public package foo has no scope, but "publicScope": "@acme" in .rk/settings.json sets one',
        fix: Findings.manual("rename it to @acme/foo"),
      },
    ]);
  });

  /** The folder, from the root, of each package reported for not being named as its folder is. */
  const misplacedIn = (files: Parameters<typeof RepoFiles.repoOf>[0]) =>
    findingsOf(RepoFiles.repoOf(files))
      .filter(({ problem }) => problem.includes("its folder is named"))
      .map(({ location }) => RepoFiles.posix.dirname(location));

  it("flags a package whose folder isn't named for it, public or private, in a group folder too", () => {
    expect(
      misplacedIn({
        "packages/a/package.json": { name: "@repo/b", private: true },
        "packages/c/package.json": { name: "@acme/d" },
        "packages/tooling/e/package.json": { name: "@repo/tooling-e", private: true },
        "packages/tooling/f/package.json": { name: "@repo/tooling", private: true },
      }),
    ).toEqual(["packages/a", "packages/c", "packages/tooling/e", "packages/tooling/f"]);
  });

  it("flags none whose folder matches, whatever its scope, and none outside packages/", () => {
    expect(
      misplacedIn({
        "ai-docs/package.json": { name: "@repo/docs", private: true },
        "apps/web/package.json": { name: "@repo/site", private: true },
        "packages/a/package.json": { name: "@repo/a", private: true },
        "packages/b/package.json": { name: "@other/b", private: true },
        "packages/c/package.json": { name: "c", private: true },
        "packages/nameless/package.json": { private: true },
        "packages/tooling/d/package.json": { name: "@repo/d", private: true },
      }),
    ).toEqual([]);
  });

  const MATCH_FOLDER = "rename the package to match its folder";

  it.each([
    {
      what: "either, when both can be made",
      dir: "packages/widget",
      name: "@repo/gadget",
      fixes: [`rename the folder to gadget, or ${MATCH_FOLDER}`],
    },
    {
      what: "either, beside the rename into its scope, which leaves the rest of its name",
      dir: "packages/widget",
      name: "@other/gadget",
      fixes: ["rename it to @repo/gadget", `rename the folder to gadget, or ${MATCH_FOLDER}`],
    },
    {
      what: "not the folder, when the name in its scope is taken",
      dir: "packages/widget",
      name: "@other/taken",
      fixes: ["rename it to a name in @repo, other than @repo/taken, which is taken", MATCH_FOLDER],
    },
    {
      what: "not the folder, when another package has its name",
      dir: "packages/widget",
      name: "@repo/taken",
      fixes: ["rename all but one of them", MATCH_FOLDER],
    },
    {
      what: "not the folder, when another package is in the one it would have",
      dir: "packages/widget",
      name: "@repo/pub",
      fixes: [MATCH_FOLDER],
    },
    {
      what: "not the folder, when npm wouldn't take the name",
      dir: "packages/widget",
      name: "@repo/foo/bar",
      fixes: [MATCH_FOLDER],
    },
    {
      what: "either, when the folder's name starts with _, which npm takes after a scope",
      dir: "packages/_lib",
      name: "@repo/lib",
      fixes: ["rename the folder to lib, or rename the package to match its folder"],
    },
    {
      what: "not the package, when npm wouldn't take the folder's name for a new one",
      dir: "packages/lib~",
      name: "@repo/lib",
      fixes: ["rename the folder to lib"],
    },
    {
      what: "both, when npm would take neither name",
      dir: "packages/lib~",
      name: "@repo/",
      fixes: ["rename both to one name that npm takes"],
    },
  ])("says to rename $what", ({ dir, name, fixes }) => {
    const repo = RepoFiles.withPackages(
      privatePackage("packages/tooling/taken"),
      RepoFiles.publicPackage("packages/pub"),
      privatePackage(dir, { name }),
    );
    const location = `${dir}/package.json`;
    expect(
      findingsOf(repo).flatMap((found) =>
        found.location === location && found.fix._tag === "Manual" ? [found.fix] : [],
      ),
    ).toEqual(fixes.map((fix) => Findings.manual(fix)));
  });

  it("names no rename into the scope of a name npm wouldn't take", () => {
    for (const name of ["foo/bar", "@foo", "@other/"]) {
      const repo = RepoFiles.repoOf({ "packages/foo/package.json": { name, private: true } });
      expect(findingsOf(repo).map(({ fix }) => fix)).toContainEqual(
        Findings.manual("rename it to a name in @repo, such as @repo/my-package"),
      );
    }
  });

  describe("a build config a person wrote by hand", () => {
    const withBuildConfig = (buildConfig: string) =>
      RepoFiles.withPackages(RepoFiles.publicPackage("packages/bar"), {
        dir: "packages/foo",
        json: { name: "@acme/foo", dependencies: { "@acme/bar": "workspace:*" } },
        buildConfig,
      });
    const buildConfigWrites = (buildConfig: string) =>
      Effect.map(check(withBuildConfig(buildConfig)), ({ writes }) =>
        writes.filter(({ path }) => path === RepoFiles.at("packages/foo/tsconfig.build.json")),
      );

    it.layer(Path.layer)((it) => {
      it.effect.each([
        `{\n  "compilerOptions": ${JSON.stringify(TestRepo.libraryCompilerOptions)},\n  "references": [{ "path": "../bar/tsconfig.build.json" },],\n}\n`,
        `{ "compilerOptions": ${JSON.stringify(TestRepo.libraryCompilerOptions)}, "references": [{ "path": "../bar/tsconfig.build.json", "circular": true }] }\n`,
      ])("stays as it is when already in line: %s", (buildConfig) =>
        Effect.gen(function* () {
          expect(yield* buildConfigWrites(buildConfig)).toEqual([]);
        }),
      );

      it.effect("is a finding when it can't be read, beside the others", () =>
        Effect.gen(function* () {
          const { findings } = yield* check(withBuildConfig('{ "references": [] "a": 1 }'));
          expect(findings).toContainEqual(
            expect.objectContaining({ location: RepoFiles.at("packages/foo/tsconfig.build.json") }),
          );
        }),
      );
    });
  });
});
