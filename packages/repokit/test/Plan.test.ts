/**
 * The planners below `rk`, for what a run of it can't show cheaply: layouts a
 * command test would need a Repo built for each, a generated file's text, and
 * the steps of one run sharing a Draft. A behaviour `rk` shows is tested in
 * `commands.test.ts`, with the words a person reads; here an error is checked
 * by its tag.
 */
import { describe, expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as Schema from "effect/Schema";
import * as RepoFiles from "./utils/repoFiles.ts";
import * as TestRepo from "./utils/testRepo.ts";
import { SETTINGS } from "./utils/testSettings.ts";
import type * as Model from "#src/repo/Model";
import * as Plan from "#src/repo/Plan";
import type * as Starters from "#src/repo/Starters";

/** A small Starter, whose files name their package by its placeholder. */
const STARTER: Starters.Starter = {
  packageName: "@starter/library",
  command: Option.none(),
  files: new Map([
    ["src/index.ts", "export const greet = 1;\n"],
    ["test/index.test.ts", 'import { greet } from "@starter/library";\n'],
  ]),
};
/** `Plan.create` of a Library from `STARTER`, in `packages/` unless given another folder. */
const createLibrary = (options: {
  readonly name: string;
  readonly visibility: Model.Visibility;
  readonly dir?: string;
}) => {
  const { name, visibility, dir = "packages" } = options;
  return Plan.create({
    kind: "library",
    starter: STARTER,
    dir,
    name: TestRepo.newName(name),
    visibility,
    link: false,
  });
};

/** What a planner decided in `repo`, with what it changed there once committed. */
const planned = <A extends object, E, R>(
  repo: RepoFiles.RepoFiles,
  planner: Effect.Effect<A, E, R>,
  settings = SETTINGS,
) =>
  Effect.gen(function* () {
    const plan = yield* planner;
    return { ...plan, ...(yield* RepoFiles.commit) };
  }).pipe(RepoFiles.inRepo(repo, settings));

type Committed = Effect.Success<typeof RepoFiles.commit>;

/** The text a plan writes to `file`. */
const written = (plan: Committed, file: string) => plan.contents.get(RepoFiles.at(file));
/** Whether the plan creates or updates `file`, or doesn't write it. */
const writeKind = (plan: Committed, file: string) =>
  plan.changes.find((change) => "path" in change && change.path === RepoFiles.at(file))?._tag;
const writtenJson = (plan: Committed, file: string) => {
  const contents = written(plan, file);
  return contents === undefined ? undefined : JSON.parse(contents);
};

const makePublic = (repo: RepoFiles.RepoFiles, name: string) =>
  planned(repo, Plan.makePublic({ name: TestRepo.ref(name) }));

layer(Path.layer)((it) => {
  describe("Plan.makePublic", () => {
    it.effect("renames into the scope across sources and manifests, drops private, and syncs", () =>
      Effect.gen(function* () {
        const repo = RepoFiles.repoOf({
          "packages/foo/package.json": { name: "@repo/foo", private: true },
          "packages/foo/test/index.test.ts": 'import { x } from "@repo/foo";\n',
          "packages/foo-extra/package.json": { name: "@repo/foo-extra", private: true },
          "packages/app/package.json": {
            name: "@repo/app",
            private: true,
            dependencies: { "@repo/foo": "workspace:*", "@repo/foo-extra": "workspace:*" },
          },
          "packages/app/src/main.ts": 'import "@repo/foo/Thing";\nimport "@repo/foo-extra";\n',
        });

        const plan = yield* makePublic(repo, "@repo/foo");

        expect(plan).toMatchObject({ from: "@repo/foo", to: "@acme/foo" });
        const manifest = writtenJson(plan, "packages/foo/package.json");
        expect(manifest.name).toBe("@acme/foo");
        expect(manifest.private).toBeUndefined();
        expect(manifest.publishConfig.access).toBe("public");
        expect(manifest.engines).toEqual({ node: ">=26.14" });
        expect(written(plan, "packages/foo/tsconfig.build.json")).toBeDefined();
        expect(written(plan, "packages/foo/test/index.test.ts")).toContain('from "@acme/foo"');
        expect(Object.keys(writtenJson(plan, "packages/app/package.json").dependencies)).toEqual([
          "@acme/foo",
          "@repo/foo-extra",
        ]);
        expect(written(plan, "packages/app/src/main.ts")).toBe(
          'import "@acme/foo/Thing";\nimport "@repo/foo-extra";\n',
        );
        // What it read it updates; the build config the package lacked it creates.
        expect(writeKind(plan, "packages/foo/test/index.test.ts")).toBe("Update");
        expect(writeKind(plan, "packages/app/src/main.ts")).toBe("Update");
        expect(writeKind(plan, "packages/foo/package.json")).toBe("Update");
        expect(writeKind(plan, "packages/app/package.json")).toBe("Update");
        expect(writeKind(plan, "packages/foo/tsconfig.build.json")).toBe("Create");
        // One write per file, even where the rename and the check both touched it.
        expect(plan.contents.size).toBe(plan.changes.length);
      }),
    );

    it.effect("refuses one with private dependencies, listing each, in any field", () =>
      Effect.gen(function* () {
        const withPrivateDeps = RepoFiles.repoOf({
          "packages/foo/package.json": {
            name: "@repo/foo",
            private: true,
            dependencies: { "@repo/a": "workspace:*" },
            peerDependencies: { "@repo/b": "workspace:*" },
          },
          "packages/a/package.json": { name: "@repo/a", private: true },
          "packages/b/package.json": { name: "@repo/b", private: true },
        });
        const blocked = yield* Effect.flip(makePublic(withPrivateDeps, "@repo/foo"));
        expect(blocked).toMatchObject({
          _tag: "DependsOnPrivate",
          dependencies: ["@repo/a", "@repo/b"],
        });
      }),
    );

    it.effect(
      "lets a CLI bundle a private dependency, moved to devDependencies, but not a peer",
      () =>
        Effect.gen(function* () {
          const withCli = (field: string) =>
            RepoFiles.repoOf({
              "packages/tool/package.json": {
                name: "@repo/tool",
                private: true,
                bin: { tool: "./src/bin.ts" },
                exports: { "./package.json": "./package.json" },
                [field]: { "@repo/core": "workspace:*" },
              },
              "packages/core/package.json": { name: "@repo/core", private: true },
            });
          const plan = yield* makePublic(withCli("dependencies"), "@repo/tool");
          const manifest = writtenJson(plan, "packages/tool/package.json");
          expect(manifest).not.toHaveProperty("dependencies");
          expect(manifest.devDependencies).toMatchObject({ "@repo/core": "workspace:*" });
          const refused = yield* Effect.flip(makePublic(withCli("peerDependencies"), "@repo/tool"));
          expect(refused).toMatchObject({ _tag: "DependsOnPrivate", dependencies: ["@repo/core"] });
        }),
    );

    it.effect("refuses a package that depends on an app not yet private", () =>
      Effect.gen(function* () {
        // A private one is rk's: pkg make-public › of a package that depends on an app.
        const repo = RepoFiles.repoOf({
          "packages/foo/package.json": {
            name: "@repo/foo",
            private: true,
            dependencies: { "@repo/web": "workspace:*" },
          },
          "apps/web/package.json": { name: "@repo/web" },
        });
        const refused = yield* Effect.flip(makePublic(repo, "@repo/foo"));
        expect(refused).toMatchObject({ _tag: "DependsOnApp", dependencies: ["@repo/web"] });
      }),
    );
  });

  describe("Plan.create", () => {
    it.effect("extends the root's shared rules from any depth", () =>
      Effect.gen(function* () {
        const plan = yield* planned(
          RepoFiles.repoOf({}),
          createLibrary({ name: "widget", visibility: "private", dir: "packages/tooling" }),
        );
        expect(writtenJson(plan, "packages/tooling/widget/tsconfig.json").extends).toBe(
          "../../../tsconfig.base.json",
        );
      }),
    );
  });

  describe("Plan.remove", () => {
    it.effect("refuses while any member depends on it, listing each field", () =>
      Effect.gen(function* () {
        const repo = RepoFiles.repoOf({
          "packages/foo/package.json": { name: "@acme/foo" },
          "packages/app/package.json": {
            name: "@repo/app",
            private: true,
            devDependencies: { "@acme/foo": "workspace:*" },
          },
          "packages/lib/package.json": {
            name: "@acme/lib",
            peerDependencies: { "@acme/foo": "workspace:*" },
          },
          "packages/opt/package.json": {
            name: "@acme/opt",
            optionalDependencies: { "@acme/foo": "workspace:*" },
          },
        });
        const refused = yield* Effect.flip(
          planned(repo, Plan.remove({ name: TestRepo.ref("@acme/foo") })),
        );
        expect(refused).toMatchObject({
          _tag: "HasDependents",
          packageName: "@acme/foo",
          dependents: [
            { path: RepoFiles.at("packages/app/package.json"), field: "devDependencies" },
            { path: RepoFiles.at("packages/lib/package.json"), field: "peerDependencies" },
            { path: RepoFiles.at("packages/opt/package.json"), field: "optionalDependencies" },
          ],
        });
      }),
    );

    it.effect("refuses when two packages have the name and one of them is depended on", () =>
      Effect.gen(function* () {
        const repo = RepoFiles.repoOf({
          "packages/one/package.json": { name: "@repo/b", private: true },
          "packages/two/package.json": { name: "@repo/b", private: true },
          "packages/a/package.json": {
            name: "@repo/a",
            private: true,
            dependencies: { "@repo/b": "workspace:*" },
          },
        });
        const refused = yield* Effect.flip(
          planned(repo, Plan.remove({ name: TestRepo.ref("@repo/b") })),
        );
        expect(refused).toMatchObject({ _tag: "HasDependents" });
      }),
    );
  });

  /**
   * A Repo for dependency plans: `@acme/pub` and `@acme/lib` public, `@repo/priv`
   * private, all in `packages/` with `exports`, and `@repo/web` an app with
   * nothing to import or run.
   */
  const depsRepo = (manifests: Record<string, Schema.JsonObject> = {}) =>
    RepoFiles.repoOf({
      "packages/pub/package.json": { name: "@acme/pub", exports: RepoFiles.EXPORTS },
      "packages/lib/package.json": { name: "@acme/lib", exports: RepoFiles.EXPORTS },
      "packages/priv/package.json": {
        name: "@repo/priv",
        private: true,
        exports: RepoFiles.EXPORTS,
      },
      "apps/web/package.json": { name: "@repo/web", private: true },
      ...manifests,
    });

  const add = (
    repo: RepoFiles.RepoFiles,
    target: string,
    dependency: string,
    field: Plan.AddableField = "dependencies",
  ) =>
    planned(
      repo,
      Plan.addDependency({
        target: TestRepo.ref(target),
        dependency: TestRepo.ref(dependency),
        field,
      }),
    );

  /** The build references a plan leaves `dir` with, as written into its build config. */
  const referencesOf = (plan: Committed, dir: string) => {
    const contents = written(plan, `${dir}/tsconfig.build.json`) ?? "";
    return [...contents.matchAll(/"path": "([^"]+)"/g)].map((match) => match[1]);
  };

  describe("Plan.addDependency", () => {
    it.effect.each([
      { field: "dependencies", references: ["../lib/tsconfig.build.json"] },
      { field: "peerDependencies", references: ["../lib/tsconfig.build.json"] },
      { field: "devDependencies", references: [] },
    ] as const)(
      "gives a dependency in $field the build references $references",
      ({ field, references }) =>
        Effect.gen(function* () {
          const plan = yield* add(depsRepo(), "@acme/pub", "@acme/lib", field);
          expect(referencesOf(plan, "packages/pub")).toEqual(references);
        }),
    );

    it.effect("keeps the field's other entries, sorted by name", () =>
      Effect.gen(function* () {
        const repo = depsRepo({
          "packages/pub/package.json": {
            name: "@acme/pub",
            dependencies: { zod: "^4.0.0", effect: "catalog:" },
          },
        });
        const plan = yield* add(repo, "@acme/pub", "@acme/lib");
        expect(Object.keys(writtenJson(plan, "packages/pub/package.json").dependencies)).toEqual([
          "@acme/lib",
          "effect",
          "zod",
        ]);
      }),
    );

    it.effect("moves it from another field, dropping a field left empty, and references it", () =>
      Effect.gen(function* () {
        const repo = depsRepo({
          "packages/pub/package.json": {
            name: "@acme/pub",
            devDependencies: { "@acme/lib": "workspace:*" },
          },
        });
        const plan = yield* add(repo, "@acme/pub", "@acme/lib");
        const manifest = writtenJson(plan, "packages/pub/package.json");
        expect(manifest.dependencies).toEqual({ "@acme/lib": "workspace:*" });
        expect(manifest).not.toHaveProperty("devDependencies");
        expect(referencesOf(plan, "packages/pub")).toEqual(["../lib/tsconfig.build.json"]);
      }),
    );

    it.effect("a name no package has fails, listing what can be a dependency", () =>
      Effect.gen(function* () {
        const unknown = yield* Effect.flip(add(depsRepo(), "@acme/pub", "@repo/nope"));
        expect(unknown).toMatchObject({
          _tag: "UnknownPackage",
          packageName: "@repo/nope",
          where: "the Repo",
          available: [
            "@acme/lib (packages/lib)",
            "@acme/pub (packages/pub)",
            "@repo/priv (packages/priv)",
          ],
        });
      }),
    );

    it.effect.each([
      { has: "exports", dir: "packages/ui", json: { exports: { ".": "./src/index.ts" } } },
      { has: "bin", dir: "packages/tooling/cli", json: { bin: { cli: "./src/bin.ts" } } },
      { has: "bin", dir: "packages/cli", json: { bin: "./src/bin.ts" } },
      { has: "exports", dir: "libs/ui/button", json: { exports: "./src/index.ts" } },
    ])("takes a dependency in $dir with $has alone", ({ dir, json }) =>
      Effect.gen(function* () {
        const repo = depsRepo({
          [`${dir}/package.json`]: { name: "@repo/used", private: true, ...json },
        });
        const plan = yield* add(repo, "@repo/priv", "@repo/used");
        expect(writtenJson(plan, "packages/priv/package.json").dependencies).toEqual({
          "@repo/used": "workspace:*",
        });
      }),
    );

    it.effect(
      "takes an app as the target, private or not yet, and tells it of no one to publish",
      () =>
        Effect.gen(function* () {
          for (const json of [{ private: true }, {}]) {
            const repo = depsRepo({ "apps/web/package.json": { name: "@repo/web", ...json } });
            const plan = yield* add(repo, "@repo/web", "@repo/priv");
            expect(writtenJson(plan, "apps/web/package.json").dependencies).toEqual({
              "@repo/priv": "workspace:*",
            });
            expect(plan).toMatchObject({
              target: { packageName: "@repo/web", packagePath: RepoFiles.at("apps/web") },
              targetVisibility: "private",
              change: { _tag: "Added", field: "dependencies" },
            });
          }
        }),
    );

    it.effect(
      "refuses an app as the dependency, whatever it has, in any field, holding nothing",
      () =>
        Effect.gen(function* () {
          for (const json of [
            {},
            { exports: RepoFiles.EXPORTS },
            { bin: { web: "./src/bin.ts" } },
          ]) {
            for (const field of ["dependencies", "devDependencies", "peerDependencies"] as const) {
              const refused = yield* Effect.gen(function* () {
                const error = yield* Effect.flip(
                  Plan.addDependency({
                    target: TestRepo.ref("@repo/priv"),
                    dependency: TestRepo.ref("@repo/web"),
                    field,
                  }),
                );
                return { error, changes: (yield* RepoFiles.commit).changes };
              }).pipe(
                RepoFiles.inRepo(
                  depsRepo({
                    "apps/web/package.json": { name: "@repo/web", private: true, ...json },
                  }),
                ),
              );
              expect(refused.error).toMatchObject({
                _tag: "AppDependency",
                packageName: "@repo/web",
              });
              expect(refused.changes).toEqual([]);
            }
          }
        }),
    );

    it.effect("refuses the root as the dependency, even with exports", () =>
      Effect.gen(function* () {
        const repo = depsRepo({
          "package.json": { ...RepoFiles.ROOT_MANIFEST, exports: RepoFiles.EXPORTS },
        });
        const refused = yield* Effect.flip(add(repo, "@repo/priv", "monorepo"));
        expect(refused).toMatchObject({ _tag: "UnknownPackage", packageName: "monorepo" });
      }),
    );

    it.effect(
      "refuses a dependency with neither exports nor bin, in any field, holding nothing",
      () =>
        Effect.gen(function* () {
          for (const name of ["@repo/notes", "@repo/docs"]) {
            for (const field of ["dependencies", "devDependencies", "peerDependencies"] as const) {
              const refused = yield* Effect.gen(function* () {
                const error = yield* Effect.flip(
                  Plan.addDependency({
                    target: TestRepo.ref("@repo/priv"),
                    dependency: TestRepo.ref(name),
                    field,
                  }),
                );
                return { error, changes: (yield* RepoFiles.commit).changes };
              }).pipe(
                RepoFiles.inRepo(
                  depsRepo({
                    "packages/docs/package.json": { name: "@repo/docs", private: true },
                    "libs/notes/package.json": { name: "@repo/notes", private: true },
                  }),
                ),
              );
              expect(refused.error).toMatchObject({ _tag: "NothingToUse", packageName: name });
              expect(refused.changes).toEqual([]);
            }
          }
        }),
    );

    it.effect("refuses a target that isn't a package under packages/ or apps/", () =>
      Effect.gen(function* () {
        const refused = yield* Effect.flip(add(depsRepo(), "monorepo", "@acme/lib"));
        expect(refused).toMatchObject({
          _tag: "UnknownPackage",
          packageName: "monorepo",
          where: "packages/ or apps/",
          available: [
            "@acme/lib (packages/lib)",
            "@acme/pub (packages/pub)",
            "@repo/priv (packages/priv)",
            "@repo/web (apps/web)",
          ],
        });
      }),
    );

    it.effect("names packages by their package.json names, never their folders", () =>
      Effect.gen(function* () {
        const byFolder = yield* Effect.flip(add(depsRepo(), "web", "@acme/lib"));
        expect(byFolder).toMatchObject({ _tag: "UnknownPackage", packageName: "web" });
        const depByFolder = yield* Effect.flip(add(depsRepo(), "@acme/pub", "pub"));
        expect(depByFolder).toMatchObject({ _tag: "UnknownPackage", packageName: "pub" });
      }),
    );
  });

  const removeDep = (repo: RepoFiles.RepoFiles, target: string, dependency: string) =>
    planned(
      repo,
      Plan.removeDependency({ target: TestRepo.ref(target), dependency: TestRepo.ref(dependency) }),
    );

  describe("Plan.removeDependency", () => {
    it.effect(
      "takes an app out as a dependency, and the app is fixed by what a planner ends with",
      () =>
        Effect.gen(function* () {
          const repo = RepoFiles.repoOf({
            "apps/web/package.json": { name: "@repo/web", private: true },
            "apps/web/src/main.ts": "export {};\n",
            "packages/a/package.json": {
              name: "@repo/a",
              private: true,
              dependencies: { "@repo/web": "workspace:*" },
            },
          });
          const plan = yield* planned(
            repo,
            Plan.removeDependency({
              target: TestRepo.ref("@repo/a"),
              dependency: TestRepo.ref("@repo/web"),
            }),
          );
          expect(writtenJson(plan, "packages/a/package.json")).not.toHaveProperty("dependencies");
          expect(writtenJson(plan, "apps/web/package.json").imports).toEqual({
            "#src/*": "./src/*.ts",
          });
        }),
    );

    it.effect("takes the dependency's name as given, so a folder name is not resolved", () =>
      Effect.gen(function* () {
        const repo = depsRepo({
          "packages/pub/package.json": {
            name: "@acme/pub",
            dependencies: { "@acme/lib": "workspace:*" },
          },
        });
        const plan = yield* removeDep(repo, "@acme/pub", "lib");
        expect(plan).toMatchObject({ dependency: "lib", change: { _tag: "Unchanged" } });
      }),
    );
    it.effect("an entry the target lists by exactly the name given is the one removed", () =>
      Effect.gen(function* () {
        // `lib` is a raw entry, and also the folder of `@acme/lib`: only the entry goes.
        const repo = depsRepo({
          "packages/pub/package.json": {
            name: "@acme/pub",
            dependencies: { "@acme/lib": "workspace:*", lib: "workspace:*" },
          },
        });
        const plan = yield* removeDep(repo, "@acme/pub", "lib");
        expect(plan.dependency).toBe("lib");
        expect(writtenJson(plan, "packages/pub/package.json").dependencies).toEqual({
          "@acme/lib": "workspace:*",
        });
      }),
    );
  });

  describe("what a person wrote by hand", () => {
    it.effect("is no cycle when the way back is a version from npm", () =>
      Effect.gen(function* () {
        yield* Plan.addDependency({
          target: TestRepo.ref("@repo/b"),
          dependency: TestRepo.ref("@repo/a"),
          field: "dependencies",
        });
        expect(
          writtenJson(yield* RepoFiles.commit, "packages/b/package.json").dependencies,
        ).toEqual({
          "@repo/a": "workspace:*",
        });
      }).pipe(
        RepoFiles.inRepo(
          RepoFiles.repoOf({
            "packages/a/package.json": {
              name: "@repo/a",
              private: true,
              exports: RepoFiles.EXPORTS,
              dependencies: { "@repo/b": "^1.0.0" },
            },
            "packages/b/package.json": { name: "@repo/b", private: true },
          }),
        ),
      ),
    );
  });

  describe("the steps of one run", () => {
    it.effect("stop seeing a package an earlier one removed", () =>
      Effect.gen(function* () {
        yield* Plan.remove({ name: TestRepo.ref("@repo/web") });
        const refused = yield* Effect.flip(Plan.remove({ name: TestRepo.ref("@repo/web") }));
        expect(refused).toMatchObject({ _tag: "UnknownPackage", packageName: "@repo/web" });
      }).pipe(
        RepoFiles.inRepo(
          RepoFiles.repoOf({ "packages/web/package.json": { name: "@repo/web", private: true } }),
        ),
      ),
    );

    it.effect("rename nothing in a package an earlier one removed", () => {
      const repo = RepoFiles.repoOf({
        "packages/foo/package.json": { name: "@repo/foo", private: true },
        "packages/old/package.json": { name: "@repo/old", private: true },
        "packages/old/src/index.ts": 'import "@repo/foo";\n',
      });
      return Effect.gen(function* () {
        yield* Plan.remove({ name: TestRepo.ref("@repo/old") });
        yield* Plan.makePublic({
          name: TestRepo.ref("@repo/foo"),
        });
        const { contents } = yield* RepoFiles.commit;
        expect([...contents.keys()].filter((file) => file.includes("packages/old"))).toEqual([]);
      }).pipe(RepoFiles.inRepo(repo));
    });

    it.effect("hold nothing when refused", () => {
      const repo = RepoFiles.repoOf({
        "packages/foo/package.json": {
          name: "@repo/foo",
          private: true,
          dependencies: { "@repo/bar": "workspace:*" },
        },
        "packages/bar/package.json": { name: "@repo/bar", private: true },
      });
      return Effect.gen(function* () {
        const refused = yield* Effect.flip(Plan.makePublic({ name: TestRepo.ref("@repo/foo") }));
        expect(refused).toMatchObject({ _tag: "DependsOnPrivate" });
        expect((yield* RepoFiles.commit).changes).toEqual([]);
      }).pipe(RepoFiles.inRepo(repo));
    });
  });
});
