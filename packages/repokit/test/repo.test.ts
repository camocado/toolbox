import { NodeServices } from "@effect/platform-node";
import { describe, expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, Option, Path, type Schema } from "effect";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Findings from "@camocado/clikit/Findings";
import { ProcessExited } from "@camocado/clikit/CliKitError";
import * as Subprocess from "@camocado/clikit/Subprocess";
import { ChildProcess } from "effect/process";
import * as RepoError from "#src/internal/repo/repo-error";
import * as Model from "#src/internal/repo/model";
import * as Plan from "#src/internal/repo/plan";
import * as Settings from "#src/internal/repo/settings";
import * as TsCompiler from "#src/internal/repo/ts-compiler";
import { SETTINGS } from "./settings.ts";
import * as TestRepo from "./TestRepo.ts";
import * as TestToolchain from "./TestToolchain.ts";
import * as Repo from "#src/internal/repo/repo";

/**
 * The service against a real directory, with the toolchain faked: members are
 * every directory the fixture gives a `package.json`, as pnpm would list them
 * for a `packages/*` glob, and installing and formatting record that they ran.
 */

const fixture = Effect.fnUntraced(function* (files: Record<string, Schema.JsonObject | string>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  // Resolved, as the Repo's root is: on macOS the temp folder is behind a symlink.
  const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "repokit-repo-" }));
  const all: Record<string, Schema.JsonObject | string> = {
    "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
    "package.json": { name: "monorepo", private: true },
    ...files,
  };
  for (const [file, contents] of Object.entries(all)) {
    const full = path.join(root, file);
    yield* fs.makeDirectory(path.dirname(full), { recursive: true });
    yield* fs.writeFileString(
      full,
      typeof contents === "string" ? contents : `${JSON.stringify(contents, null, 2)}\n`,
    );
  }
  const memberDirs = Object.keys(all)
    .filter((file) => path.basename(file) === "package.json")
    .map((file) => path.dirname(file));
  return { root, memberDirs };
});

/** The files of the template the tests' CLI ships, its own install included. */
const TEMPLATE: Readonly<Record<string, string>> = {
  "package.json": JSON.stringify({
    name: "@repo/pkg-effect",
    version: "0.0.0",
    private: true,
    exports: { ".": "./src/index.ts" },
  }),
  "tsconfig.json": '{ "extends": "../../../../../tsconfig.base.json" }\n',
  "src/index.ts": 'export * as Greeter from "./Greeter.ts";\n',
  "src/Greeter.ts": 'export const id = "@repo/pkg-effect/Greeter";\n',
  "test/Greeter.test.ts": 'import { Greeter } from "@repo/pkg-effect";\n\nGreeter.id;\n',
  "node_modules/effect/package.json": JSON.stringify({ name: "effect" }),
};

/** A CLI's templates directory, outside the Repo it works in, as an installed CLI's is. */
const templatesFixture = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const templatesDir = yield* fs.makeTempDirectoryScoped({ prefix: "repokit-templates-" });
  for (const [file, contents] of Object.entries(TEMPLATE)) {
    const full = path.join(templatesDir, "pkg/pkg-effect", file);
    yield* fs.makeDirectory(path.dirname(full), { recursive: true });
    yield* fs.writeFileString(full, contents);
  }
  // The build templates for public packages, as repokit ships them.
  yield* fs.makeDirectory(path.join(templatesDir, "build"));
  for (const file of ["bin.mjs", "vite.config.ts"] as const) {
    yield* fs.writeFileString(path.join(templatesDir, "build", file), TestRepo.buildTemplate(file));
  }
  return templatesDir;
});

/** Build a fixture and run `use` against a repo rooted there. */
const inRepo = Effect.fnUntraced(function* <A, E, R>(
  files: Record<string, Schema.JsonObject | string>,
  use: (repo: Repo.Service, root: string) => Effect.Effect<A, E, R>,
  toolchain: Pick<TestToolchain.Options, "format" | "patterns"> & {
    /** The CLI's templates, from the root, when they are in the Repo itself. */
    readonly templatesIn?: string;
    readonly settings?: Settings.Settings;
  } = {},
) {
  const { root, memberDirs } = yield* fixture(files);
  const { templatesIn, settings = SETTINGS, ...faked } = toolchain;
  const templatesDir =
    templatesIn === undefined ? yield* templatesFixture : `${root}/${templatesIn}`;
  return yield* Effect.gen(function* () {
    return yield* use(yield* Repo.Repo, root);
  }).pipe(
    Effect.provide(
      Layer.mergeAll(
        Layer.succeed(Settings.Current, settings),
        Repo.layerAt({ root, templatesDir }).pipe(
          Layer.provideMerge(TestToolchain.layer({ ...faked, root, members: memberDirs })),
        ),
        Draft.layerFileSystem,
      ),
    ),
  );
});

/** What a package that can be a dependency exports. */
const EXPORTS = { ".": "./src/index.ts" };

/** An existing package as a person names it: its package.json name. */
const ref = (value: string) => Model.PackageRef.make(value);
/** A new package's package.json name, decoded as `pkg add` decodes it. */
const newName = (value: string) => Effect.runSync(Model.decodeNewPackageName(value));

/** The names a list of packages gives back when picked. */
const names = (listed: ReadonlyArray<Model.ListedPackage>) => listed.map((one) => one.packageName);

const read = Effect.fnUntraced(function* (root: string, file: string) {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.readFileString(`${root}/${file}`);
});

const exists = Effect.fnUntraced(function* (root: string, file: string) {
  const fs = yield* FileSystem.FileSystem;
  return yield* fs.exists(`${root}/${file}`);
});

/** Commit what the run's Draft holds, or under a dry run only report it. */
const commit = (options: { readonly dryRun: boolean } = { dryRun: false }) =>
  Effect.flatMap(Draft.Draft, (draft) =>
    draft.commit.pipe(Effect.provideService(DryRun.DryRun, options.dryRun)),
  );

/** Check the Repo and commit what it holds, or under a dry run only report it. */
const checkAndCommit = Effect.fnUntraced(function* (
  repo: Repo.Service,
  options: { readonly dryRun: boolean },
) {
  yield* repo.check.pipe(Effect.provideServiceEffect(Findings.Findings, Findings.make));
  return yield* commit(options);
});

layer(NodeServices.layer)("Repo", (it) => {
  describe("check", () => {
    it.effect(
      "writes nothing until the Draft commits, then formats, and a second check is empty",
      () =>
        inRepo(
          {
            "packages/foo/package.json": {
              name: "@acme/foo",
              exports: { ".": "./src/index.ts" },
              dependencies: { "@acme/bar": "workspace:*" },
            },
            "packages/bar/package.json": { name: "@acme/bar" },
            "packages/bar/tsconfig.build.json": `{\n  // keep me\n  "extends": "./tsconfig.json",\n  "references": []\n}\n`,
          },
          (repo, root) =>
            Effect.gen(function* () {
              const toolchain = yield* TestToolchain.TestToolchain;
              expect(yield* checkAndCommit(repo, { dryRun: true })).toMatchObject({
                runs: ["vp fmt"],
              });
              expect(yield* exists(root, "packages/foo/tsconfig.build.json")).toBe(false);
              expect(yield* toolchain.ran).toEqual([]);

              const committed = yield* checkAndCommit(repo, { dryRun: false });
              const files = committed.changes.flatMap((change) =>
                "path" in change ? [change.path] : [],
              );
              expect(files).toContain(`${repo.root}/packages/foo/tsconfig.build.json`);
              expect(committed).toMatchObject({ runs: ["vp fmt"], userRuns: [] });
              expect(yield* toolchain.ran).toEqual([TestToolchain.ToolCall.Format({ files })]);
              expect(yield* read(root, "packages/foo/tsconfig.build.json")).toContain(
                '{ "path": "../bar/tsconfig.build.json" }',
              );
              expect(yield* read(root, "packages/bar/tsconfig.build.json")).toContain("// keep me");
              expect(yield* checkAndCommit(repo, { dryRun: false })).toMatchObject({
                changes: [],
                runs: [],
              });
            }),
        ),
    );
  });

  describe("the repo at CliKit's root", () => {
    /** The root `Repo.layer` loads, with `root` as CliKit's `Root`. */
    const loadedAt = Effect.fnUntraced(function* (root: string) {
      const repo = Repo.layer({ templatesDir: yield* templatesFixture }).pipe(
        Layer.provide(Layer.succeed(CliKit.Root, root)),
      );
      return yield* Effect.map(Repo.Repo, ({ root }) => root).pipe(Effect.provide(repo));
    });

    it.effect("loads from a root holding the marker", () =>
      Effect.gen(function* () {
        const { root } = yield* fixture({});
        expect(yield* loadedAt(root)).toBe(yield* (yield* FileSystem.FileSystem).realPath(root));
      }),
    );

    it.effect("fails with NoRepoRoot when the root holds no marker", () =>
      Effect.gen(function* () {
        const { root } = yield* fixture({});
        const outside = (yield* Path.Path).join(root, "packages");
        yield* (yield* FileSystem.FileSystem).makeDirectory(outside, { recursive: true });
        expect(yield* Effect.flip(loadedAt(outside))).toBeInstanceOf(RepoError.NoRepoRoot);
      }),
    );
  });

  describe("reading the repo", () => {
    it.effect("lists its members once, and sees what the run changes, committed or not", () =>
      inRepo(
        {
          "packages/foo/package.json": { name: "@repo/foo", private: true },
          "packages/bar/package.json": { name: "@repo/bar", private: true },
        },
        (repo) =>
          Effect.gen(function* () {
            const toolchain = yield* TestToolchain.TestToolchain;
            yield* repo.planMakePublic({ name: ref("@repo/bar"), install: false });
            expect(names(yield* repo.privatePackages)).toEqual(["@repo/foo"]);
            yield* repo.planRemove({ name: ref("@repo/foo"), install: false });
            expect(names(yield* repo.removablePackages)).toEqual(["@acme/bar"]);
            yield* commit();
            expect(names(yield* repo.removablePackages)).toEqual(["@acme/bar"]);
            expect(yield* toolchain.timesListed).toBe(1);
          }),
      ),
    );
  });

  describe("scopesInUse", () => {
    it.effect("are those most packages of each visibility are named in, wherever they are", () =>
      inRepo(
        {
          "package.json": { name: "@root/monorepo", private: true },
          "packages/a/package.json": { name: "@internal/a", private: true },
          "lib/b/package.json": { name: "@internal/b", private: true },
          "lib/c/package.json": { name: "@elsewhere/c", private: true },
          "lib/d/package.json": { name: "unscoped", private: true },
          "lib/e/package.json": { name: "@acme/e" },
        },
        (repo) =>
          Effect.gen(function* () {
            expect(yield* repo.scopesInUse).toEqual({
              private: Option.some("@internal"),
              public: Option.some("@acme"),
            });
          }),
      ),
    );

    it.effect("are the first by name of those used equally, and none when no package has one", () =>
      inRepo(
        {
          "packages/a/package.json": { name: "@zed/a", private: true },
          "packages/b/package.json": { name: "@acme/b", private: true },
          "packages/c/package.json": { name: "unscoped" },
        },
        (repo) =>
          Effect.gen(function* () {
            expect(yield* repo.scopesInUse).toEqual({
              private: Option.some("@acme"),
              public: Option.none(),
            });
          }),
      ),
    );
  });

  describe("missingTools", () => {
    it.effect.each([
      { bins: ["effect-tsgo", "tsrs"], tsCompiler: "tsrs", effectTsGo: true, missing: [] },
      { bins: ["tsrs"], tsCompiler: "tsrs", effectTsGo: true, missing: ["effect-tsgo"] },
      { bins: ["tsrs"], tsCompiler: "tsrs", effectTsGo: false, missing: [] },
      { bins: ["effect-tsgo", "tsrs"], tsCompiler: "tsc", effectTsGo: true, missing: ["tsc"] },
      { bins: [], tsCompiler: "tsc", effectTsGo: true, missing: ["tsc", "effect-tsgo"] },
    ] as const)(
      "with $bins installed, tsCompiler $tsCompiler and effectTsGo $effectTsGo lack $missing",
      ({ bins, tsCompiler, effectTsGo, missing }) =>
        inRepo(
          Object.fromEntries(bins.map((bin) => [`node_modules/.bin/${bin}`, "#!/bin/sh\n"])),
          (repo) =>
            Effect.gen(function* () {
              const tools = yield* repo.missingTools(TsCompiler.tools({ tsCompiler, effectTsGo }));
              expect(tools.map((tool) => tool.bin)).toEqual(missing);
            }),
        ),
    );
  });

  describe("checkAiDocs", () => {
    /** Runs git in `root`, as a person would have before `rk`. */
    const git = Effect.fnUntraced(function* (root: string, ...args: ReadonlyArray<string>) {
      yield* Subprocess.output({ command: ChildProcess.make("git", args, { cwd: root }) });
    });
    const broken = "[x](./gone.md)\n";

    it.effect("scans files git has and new ones, but none it ignores or has only a record of", () =>
      inRepo(
        {
          ".gitignore": "ai-docs/_tmp/*\n!ai-docs/_tmp/.gitkeep\n",
          "ai-docs/added.md": broken,
          "ai-docs/deleted.md": broken,
          "ai-docs/new é.md": broken,
          "ai-docs/_tmp/.gitkeep": "",
          "ai-docs/_tmp/draft.md": broken,
          "ai-docs/ROUTER.md": "[added](./added.md) [new](<./new é.md>)\n",
        },
        (repo, root) =>
          Effect.gen(function* () {
            const fs = yield* FileSystem.FileSystem;
            yield* git(root, "init", "--quiet");
            yield* git(root, "add", "ai-docs/added.md", "ai-docs/deleted.md");
            yield* fs.remove(`${root}/ai-docs/deleted.md`);
            const findings = yield* Findings.make;
            const { checked } = yield* repo.checkAiDocs.pipe(
              Effect.provideService(Findings.Findings, findings),
            );
            expect(checked).toBe(3);
            const found = (yield* findings.reported).map(({ location, problem }) => [
              location.slice(root.length + 1),
              problem,
            ]);
            expect(found).toEqual([
              ["ai-docs/ROUTER.md", "has no link to ./_tmp/"],
              ["ai-docs/added.md", "links to ./gone.md, which doesn't exist"],
              ["ai-docs/new é.md", "links to ./gone.md, which doesn't exist"],
            ]);
          }),
      ),
    );
  });

  describe("checkAiDocs with neither ai-docs/ nor work/", () => {
    it.effect("needs no git", () =>
      inRepo({ "README.md": "[x](./gone.md)\n" }, (repo) =>
        Effect.gen(function* () {
          const { checked } = yield* repo.checkAiDocs.pipe(
            Effect.provideServiceEffect(Findings.Findings, Findings.make),
          );
          expect(checked).toBe(0);
        }),
      ),
    );
  });

  describe("planMakePublic", () => {
    it.effect("renames in dotfiles and dot-directories, never inside pruned directories", () =>
      inRepo(
        {
          "packages/foo/package.json": { name: "@repo/foo", private: true },
          "packages/app/src/index.ts": 'import * as Foo from "@repo/foo";\n',
          "packages/app/.oxlintrc.json": '{ "uses": "@repo/foo" }\n',
          ".config/settings.json": '{ "uses": "@repo/foo" }\n',
          "node_modules/cache.json": '{ "uses": "@repo/foo" }\n',
          "packages/app/node_modules/x.ts": 'import "@repo/foo";\n',
          "packages/app/dist/index.ts": 'import "@repo/foo";\n',
          ".git/state.json": '{ "uses": "@repo/foo" }\n',
        },
        (repo, root) =>
          Effect.gen(function* () {
            yield* repo.planMakePublic({ name: ref("@repo/foo"), install: false });
            const { changes } = yield* commit({ dryRun: true });
            const written = changes.flatMap((change) =>
              "path" in change ? [change.path.slice(root.length + 1)] : [],
            );
            expect(written).toEqual(
              expect.arrayContaining([
                "packages/app/src/index.ts",
                "packages/app/.oxlintrc.json",
                ".config/settings.json",
              ]),
            );
            for (const pruned of [
              "node_modules/cache.json",
              "packages/app/node_modules/x.ts",
              "packages/app/dist/index.ts",
              ".git/state.json",
            ]) {
              expect(written).not.toContain(pruned);
            }
          }),
      ),
    );
  });

  describe("planCreate and commit", () => {
    it.effect("copies the template, prunes its install, and writes the renamed copy", () =>
      inRepo({}, (repo, root) =>
        Effect.gen(function* () {
          const template = yield* repo.template("pkg-effect");
          const plan = yield* repo.planCreate({
            template,
            folder: "packages",
            name: newName("@acme/widget"),
            visibility: "public",
            install: false,
          });
          yield* commit();

          expect(plan.packageName).toBe("@acme/widget");
          const manifest = JSON.parse(yield* read(root, "packages/widget/package.json"));
          expect(manifest.name).toBe("@acme/widget");
          expect(manifest.exports["."]).toBe("./dist/index.js");
          expect(manifest.engines).toEqual({ node: ">=26" });
          expect(yield* exists(root, "packages/widget/node_modules")).toBe(false);
          expect(yield* exists(root, "packages/widget/tsconfig.build.json")).toBe(true);
          expect(yield* read(root, "packages/widget/test/Greeter.test.ts")).toContain(
            'from "@acme/widget"',
          );
          // The template's name is repointed wherever it appears, service ids included.
          expect(yield* read(root, "packages/widget/src/Greeter.ts")).toContain(
            '"@acme/widget/Greeter"',
          );
        }),
      ),
    );

    it.effect("refuses a directory that exists but is not a member", () =>
      Effect.gen(function* () {
        const error = yield* inRepo({ "packages/widget/notes.txt": "" }, (repo) =>
          Effect.gen(function* () {
            const template = yield* repo.template("pkg-effect");
            return yield* Effect.flip(
              repo.planCreate({
                template,
                folder: "packages",
                name: newName("@repo/widget"),
                visibility: "private",
                install: false,
              }),
            );
          }),
        );
        expect(error).toMatchObject({ _tag: "AlreadyExists" });
      }),
    );

    it.effect("refuses an unknown template, listing the ones there are", () =>
      Effect.gen(function* () {
        const error = yield* inRepo({}, (repo) => Effect.flip(repo.template("nope")));
        expect(error).toMatchObject({ _tag: "UnknownTemplate", template: "nope" });
        if (error._tag === "UnknownTemplate") {
          expect(error.available).toContain("pkg-effect");
        }
      }),
    );
  });

  describe("the tools after a commit", () => {
    /** A new package, as `pkg add` plans it. */
    const planWidget = Effect.fnUntraced(function* (
      repo: Repo.Service,
      options: { readonly install: boolean },
    ) {
      const template = yield* repo.template("pkg-effect");
      const name = newName("@repo/widget");
      yield* repo.planCreate({
        template,
        folder: "packages",
        name,
        visibility: "private",
        ...options,
      });
    });

    it.effect("install before they format each file the plan wrote", () =>
      inRepo({}, (repo) =>
        Effect.gen(function* () {
          const toolchain = yield* TestToolchain.TestToolchain;
          yield* planWidget(repo, { install: true });
          const committed = yield* commit();
          expect(committed).toMatchObject({ runs: ["vp install", "vp fmt"], userRuns: [] });
          const files = committed.changes.flatMap((change) =>
            change._tag === "Create" || change._tag === "Update" ? [change.path] : [],
          );
          expect(files.length).toBeGreaterThan(0);
          expect(yield* toolchain.ran).toEqual([
            TestToolchain.ToolCall.Install(),
            TestToolchain.ToolCall.Format({ files }),
          ]);
        }),
      ),
    );

    it.effect("without the install, are both left to the user, and the files are written", () =>
      inRepo({}, (repo, root) =>
        Effect.gen(function* () {
          const toolchain = yield* TestToolchain.TestToolchain;
          yield* planWidget(repo, { install: false });
          expect(yield* commit()).toMatchObject({
            runs: [],
            userRuns: ["vp install", "vp fmt"],
          });
          expect(yield* exists(root, "packages/widget/package.json")).toBe(true);
          expect(yield* toolchain.ran).toEqual([]);
        }),
      ),
    );

    it.effect("a format failure after the install fails, and leaves what it copied and wrote", () =>
      inRepo(
        {},
        (repo, root) =>
          Effect.gen(function* () {
            yield* planWidget(repo, { install: true });
            expect(yield* Effect.flip(commit())).toMatchObject({ _tag: "ProcessExited" });
            expect(yield* exists(root, "packages/widget/src/index.ts")).toBe(true);
            expect(yield* read(root, "packages/widget/package.json")).toContain("@repo/widget");
          }),
        { format: Effect.fail(new ProcessExited({ command: "vp fmt", exitCode: 1 })) },
      ),
    );

    it.effect("never format when the plan wrote nothing", () =>
      inRepo({ "packages/app/package.json": { name: "@repo/app", private: true } }, (repo) =>
        Effect.gen(function* () {
          yield* repo.planRemove({ name: ref("@repo/app"), install: true });
          expect(yield* commit({ dryRun: true })).toMatchObject({
            runs: ["vp install"],
            userRuns: [],
          });
          yield* repo.planRemove({ name: ref("@repo/app"), install: false });
          expect(yield* commit({ dryRun: true })).toMatchObject({
            runs: [],
            userRuns: ["vp install"],
          });
        }),
      ),
    );

    it.effect("are none when a dependency is already as asked", () =>
      inRepo(
        {
          "packages/a/package.json": { name: "@repo/a", private: true, exports: EXPORTS },
          "packages/b/package.json": {
            name: "@repo/b",
            private: true,
            dependencies: { "@repo/a": "workspace:*" },
          },
        },
        (repo) =>
          Effect.gen(function* () {
            yield* repo.planAddDependency({
              target: ref("@repo/b"),
              dependency: ref("@repo/a"),
              field: "dependencies",
              install: true,
            });
            yield* repo.planRemoveDependency({
              target: ref("@repo/a"),
              dependency: ref("@repo/b"),
              install: false,
            });
            expect(yield* commit()).toEqual({
              dryRun: false,
              changes: [],
              runs: [],
              userRuns: [],
            });
          }),
      ),
    );
  });

  describe("planRemove and commit", () => {
    it.effect("deletes a package nothing depends on", () =>
      inRepo({ "packages/app/package.json": { name: "@repo/app", private: true } }, (repo, root) =>
        Effect.gen(function* () {
          yield* repo.planRemove({ name: ref("@repo/app"), install: false });
          yield* commit();
          expect(yield* exists(root, "packages/app")).toBe(false);
        }),
      ),
    );
  });

  describe("planAddDependency, planRemoveDependency and commit", () => {
    it.effect("writes the entry and the reference, then takes both out again", () =>
      inRepo(
        {
          "pnpm-workspace.yaml": "packages:\n  - apps/*\n  - packages/*\n",
          "packages/a/package.json": { name: "@acme/a" },
          "packages/b/package.json": { name: "@acme/b", exports: EXPORTS },
          "apps/web/package.json": { name: "@repo/web", private: true },
        },
        (repo, root) =>
          Effect.gen(function* () {
            expect(names(yield* repo.dependencyTargets)).toEqual([
              "@acme/a",
              "@acme/b",
              "@repo/web",
            ]);
            expect(
              names(
                yield* repo.addableDependencies({ target: ref("@acme/a"), field: "dependencies" }),
              ),
            ).toEqual(["@acme/b"]);

            yield* repo.planAddDependency({
              target: ref("@acme/a"),
              dependency: ref("@acme/b"),
              field: "dependencies",
              install: false,
            });
            expect(yield* commit()).toMatchObject({ userRuns: ["vp install", "vp fmt"] });
            expect(JSON.parse(yield* read(root, "packages/a/package.json")).dependencies).toEqual({
              "@acme/b": "workspace:*",
            });
            expect(yield* read(root, "packages/a/tsconfig.build.json")).toContain(
              "../b/tsconfig.build.json",
            );
            expect(names(yield* repo.removableDependencies({ target: ref("@acme/a") }))).toEqual([
              "@acme/b",
            ]);

            yield* repo.planRemoveDependency({
              target: ref("@acme/a"),
              dependency: ref("@acme/b"),
              install: false,
            });
            expect(yield* commit()).toMatchObject({ userRuns: ["vp install", "vp fmt"] });
            expect(JSON.parse(yield* read(root, "packages/a/package.json"))).not.toHaveProperty(
              "dependencies",
            );
            expect(yield* read(root, "packages/a/tsconfig.build.json")).not.toContain(
              "../b/tsconfig.build.json",
            );
          }),
      ),
    );
  });

  describe("the names dep add and dep rm offer", () => {
    const files = {
      "pnpm-workspace.yaml":
        "packages:\n  - apps/*\n  - packages/*\n  - packages/repokit/templates/pkg/*\n",
      "packages/a/package.json": {
        name: "@repo/a",
        private: true,
        devDependencies: { "@repo/b": "workspace:*", zod: "^4.0.0" },
      },
      "packages/b/package.json": { name: "@repo/b", private: true, exports: EXPORTS },
      "packages/c/package.json": { name: "@repo/c", private: true, exports: EXPORTS },
      "packages/docs/package.json": {
        name: "@repo/docs",
        private: true,
        dependencies: { "@repo/gone": "workspace:*" },
      },
      "apps/api/package.json": { name: "@repo/api", private: true, exports: EXPORTS },
      "apps/web/package.json": { name: "@repo/web", private: true },
      "packages/repokit/package.json": { name: "@camocado/repokit", bin: { rk: "./src/bin.ts" } },
      "packages/repokit/templates/pkg/pkg-effect/package.json": { name: "@repo/pkg-effect" },
    };

    it.effect("targets are the managed packages and the apps; never a template or the root", () =>
      inRepo(
        files,
        (repo) =>
          Effect.gen(function* () {
            expect(names(yield* repo.dependencyTargets)).toEqual([
              "@camocado/repokit",
              "@repo/a",
              "@repo/api",
              "@repo/b",
              "@repo/c",
              "@repo/docs",
              "@repo/web",
            ]);
          }),
        { templatesIn: "packages/repokit/templates" },
      ),
    );

    it.effect(
      "dep add offers what has exports or bin, but an app, the target and what is already in the field",
      () =>
        inRepo(files, (repo) =>
          Effect.gen(function* () {
            const offered = (target: string, field: Plan.AddableField) =>
              repo.addableDependencies({ target: ref(target), field });
            expect(names(yield* offered("@repo/a", "devDependencies"))).toEqual([
              "@camocado/repokit",
              "@repo/c",
            ]);
            expect(names(yield* offered("@repo/a", "dependencies"))).toEqual([
              "@camocado/repokit",
              "@repo/b",
              "@repo/c",
            ]);
          }),
        ),
    );

    it.effect("dep rm offers the target's Repo dependencies, those no package has included", () =>
      inRepo(files, (repo, root) =>
        Effect.gen(function* () {
          expect(yield* repo.removableDependencies({ target: ref("@repo/a") })).toEqual([
            { packageName: "@repo/b", packagePath: `${root}/packages/b` },
          ]);
          // No package has it, so there is nowhere to show beside it.
          expect(yield* repo.removableDependencies({ target: ref("@repo/docs") })).toEqual([
            { packageName: "@repo/gone", packagePath: undefined },
          ]);
        }),
      ),
    );

    it.effect("an unknown target fails before anything is offered", () =>
      inRepo(
        files,
        (repo) =>
          Effect.gen(function* () {
            const failed = yield* Effect.flip(
              repo.removableDependencies({ target: ref("@repo/pkg-effect") }),
            );
            expect(failed).toMatchObject({
              _tag: "UnknownPackage",
              packageName: "@repo/pkg-effect",
            });
          }),
        { templatesIn: "packages/repokit/templates" },
      ),
    );
  });

  describe("in a Repo that groups packages in packages/tooling/, with tools/ not managed", () => {
    const files = {
      "packages/a/package.json": { name: "@repo/a", private: true },
      "packages/tooling/b/package.json": { name: "@repo/b", private: true, exports: EXPORTS },
      "packages/c/package.json": { name: "@acme/c" },
      "tools/gen/package.json": {
        name: "@repo/gen",
        private: true,
        exports: EXPORTS,
        dependencies: { "@repo/b": "workspace:*" },
      },
    };
    // A group folder needs its own pattern for pnpm to list what is in it.
    const options = { patterns: ["packages/*", "packages/*/*", "tools/*"] };

    it.effect("commands offer the packages under packages/ alone, grouped ones too", () =>
      inRepo(
        files,
        (repo) =>
          Effect.gen(function* () {
            expect(names(yield* repo.removablePackages)).toEqual(["@acme/c", "@repo/a", "@repo/b"]);
            expect(names(yield* repo.privatePackages)).toEqual(["@repo/a", "@repo/b"]);
            expect(names(yield* repo.dependencyTargets)).toEqual(["@acme/c", "@repo/a", "@repo/b"]);
          }),
        options,
      ),
    );

    it.effect("a package in tools/ is refused, listing those each command can act on", () =>
      inRepo(
        files,
        (repo) =>
          Effect.gen(function* () {
            const name = ref("@repo/gen");
            const install = false;
            const dependency = { target: name, dependency: ref("@repo/b"), install };
            const refusals = [
              {
                where: "packages/",
                refused: yield* Effect.flip(repo.planRemove({ name, install })),
              },
              {
                where: "packages/",
                refused: yield* Effect.flip(repo.planMakePublic({ name, install })),
              },
              {
                where: "packages/ or apps/",
                refused: yield* Effect.flip(
                  repo.planAddDependency({ ...dependency, field: "dependencies" }),
                ),
              },
              {
                where: "packages/ or apps/",
                refused: yield* Effect.flip(repo.planRemoveDependency(dependency)),
              },
            ];
            for (const { where, refused } of refusals) {
              expect(refused.message).toBe(
                `no package in ${where} is named @repo/gen. Available: @acme/c (packages/c), @repo/a (packages/a), @repo/b (packages/tooling/b)`,
              );
            }
            expect((yield* commit()).changes).toEqual([]);
          }),
        options,
      ),
    );

    it.effect("a dependency and a dependent still count wherever they are", () =>
      inRepo(
        files,
        (repo, root) =>
          Effect.gen(function* () {
            const refused = yield* Effect.flip(
              repo.planRemove({ name: ref("@repo/b"), install: false }),
            );
            expect(refused).toMatchObject({
              _tag: "HasDependents",
              dependents: [{ path: `${root}/tools/gen/package.json` }],
            });
            const target = ref("@repo/a");
            expect(
              names(yield* repo.addableDependencies({ target, field: "dependencies" })),
            ).toEqual(["@repo/b", "@repo/gen"]);
          }),
        options,
      ),
    );

    it.effect("pkg add creates there", () =>
      inRepo(
        files,
        (repo, root) =>
          Effect.gen(function* () {
            const template = yield* repo.template("pkg-effect");
            yield* repo.planCreate({
              template,
              folder: "packages/tooling",
              name: newName("widget"),
              visibility: "public",
              install: false,
            });
            yield* commit();
            expect(JSON.parse(yield* read(root, "packages/tooling/widget/package.json")).name).toBe(
              "@acme/widget",
            );
          }),
        options,
      ),
    );

    it.effect("a package at any depth under packages/ is managed", () =>
      inRepo(
        { ...files, "packages/tooling/deep/d/package.json": { name: "@repo/d", private: true } },
        (repo) =>
          Effect.gen(function* () {
            expect(names(yield* repo.removablePackages)).toEqual([
              "@acme/c",
              "@repo/a",
              "@repo/b",
              "@repo/d",
            ]);
          }),
        { patterns: [...options.patterns, "packages/tooling/deep/*"] },
      ),
    );

    const install = false;
    const [a, b] = [ref("@repo/a"), ref("@repo/b")];
    const manifest = (root: string, dir: string) =>
      Effect.map(read(root, `${dir}/package.json`), (text) => JSON.parse(text));

    it.effect("dep add adds there", () =>
      inRepo(
        files,
        (repo, root) =>
          Effect.gen(function* () {
            const field = "dependencies";
            yield* repo.planAddDependency({ target: a, dependency: b, field, install });
            yield* commit();
            expect((yield* manifest(root, "packages/a")).dependencies).toEqual({
              "@repo/b": "workspace:*",
            });
          }),
        options,
      ),
    );

    it.effect("dep rm removes there", () =>
      inRepo(
        {
          ...files,
          "packages/a/package.json": {
            name: "@repo/a",
            private: true,
            dependencies: { "@repo/b": "workspace:*" },
          },
        },
        (repo, root) =>
          Effect.gen(function* () {
            yield* repo.planRemoveDependency({ target: a, dependency: b, install });
            yield* commit();
            expect(yield* manifest(root, "packages/a")).not.toHaveProperty("dependencies");
          }),
        options,
      ),
    );

    it.effect("pkg make-public renames there, and in dependents that aren't managed", () =>
      inRepo(
        files,
        (repo, root) =>
          Effect.gen(function* () {
            yield* repo.planMakePublic({ name: b, install });
            yield* commit();
            expect((yield* manifest(root, "packages/tooling/b")).name).toBe("@acme/b");
            expect((yield* manifest(root, "tools/gen")).dependencies).toEqual({
              "@acme/b": "workspace:*",
            });
          }),
        options,
      ),
    );

    it.effect("pkg rm deletes there", () =>
      inRepo(
        files,
        (repo, root) =>
          Effect.gen(function* () {
            yield* repo.planRemove({ name: a, install });
            yield* commit();
            expect(yield* exists(root, "packages/a")).toBe(false);
          }),
        options,
      ),
    );
  });

  describe("newPackageFolders", () => {
    it.effect(
      "are those under packages/ a pattern reaches whatever the name, never templates",
      () =>
        Effect.gen(function* () {
          const folders = yield* inRepo(
            { "packages/repokit/templates/pkg/t/package.json": { name: "@repo/t" } },
            (repo) => repo.newPackageFolders,
            {
              patterns: [
                ...["ai-docs", "lib/*", "packages/*", "./packages/tooling/*"],
                ...["packages/*/*", "packages/repokit/templates/pkg/*", "!packages/old-*"],
              ],
              templatesIn: "packages/repokit/templates",
            },
          );
          expect(folders).toEqual(["packages", "packages/tooling"]);
        }),
    );
  });

  describe("removablePackages and privatePackages", () => {
    it.effect("offer the managed packages; rm offers every one", () =>
      Effect.gen(function* () {
        const [removable, publishable] = yield* inRepo(
          {
            "packages/repokit/package.json": { name: "@camocado/repokit", private: true },
            "packages/clikit/package.json": { name: "@camocado/clikit", private: true },
            "packages/b/package.json": { name: "@repo/b", private: true },
            "packages/a/package.json": { name: "@acme/a" },
          },
          (repo) => Effect.all([repo.removablePackages, repo.privatePackages]),
        );
        expect(names(removable)).toEqual([
          "@acme/a",
          "@camocado/clikit",
          "@camocado/repokit",
          "@repo/b",
        ]);
        expect(names(publishable)).toEqual(["@camocado/clikit", "@camocado/repokit", "@repo/b"]);
      }),
    );
  });
});
