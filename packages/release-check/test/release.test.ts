import { NodeServices } from "@effect/platform-node";
import { describe, expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path } from "effect";
import * as Consumer from "@repo/release-check/Consumer";

/**
 * The release check: the Public packages built, packed with pnpm and
 * installed from their tarballs into a throwaway Repo outside this
 * Repo, then run there the way another Repo runs them, from
 * `node_modules`. The only tests that see what a consumer sees. Building and
 * installing take a while, so every test shares one consumer.
 */

const consumer = Consumer.layer.pipe(Layer.provideMerge(NodeServices.layer));

/** Whether `dir` under an installed package exists. */
const installedHas = Effect.fnUntraced(function* (options: {
  readonly name: string;
  readonly dir: string;
}) {
  const { name, dir } = options;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const { root } = yield* Consumer.Consumer;
  return yield* fs.exists(path.join(root, "node_modules", name, dir));
});

layer(consumer, { timeout: "5 minutes", excludeTestServices: true })("release check", (it) => {
  describe("the tarballs", () => {
    it.effect("each carry the build and the source beside it", () =>
      Effect.gen(function* () {
        const { packages } = yield* Consumer.Consumer;
        for (const name of packages) {
          expect({ name, dist: yield* installedHas({ name, dir: "dist" }) }).toEqual({
            name,
            dist: true,
          });
          expect({ name, src: yield* installedHas({ name, dir: "src" }) }).toEqual({
            name,
            src: true,
          });
        }
      }),
    );

    it.effect("carry what repokit adds to a package, and clikit-repo none of it", () =>
      Effect.gen(function* () {
        for (const dir of ["templates", "fragments"]) {
          expect(yield* installedHas({ name: "@camocado/repokit", dir })).toBe(true);
          expect(yield* installedHas({ name: "@camocado/clikit-repo", dir })).toBe(false);
        }
      }),
    );
  });

  describe("rk from node_modules", () => {
    it.effect("starts and prints its help", () =>
      Effect.gen(function* () {
        const { rk } = yield* Consumer.Consumer;
        const result = yield* rk(["--help"]);
        expect(result).toMatchObject({ exitCode: 0 });
        expect(result.stdout).toContain("pkg");
      }),
    );

    it.effect("init set the Repo up, naming a JSON Schema the install has", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const { root } = yield* Consumer.Consumer;
        const file = path.join(root, ".rk/settings.json");
        const settings = JSON.parse(yield* fs.readFileString(file));
        expect(settings).toMatchObject({
          privateScope: "@acme",
          publicScope: "@acme-public",
          workspaces: ["packages/*"],
          tsCompilerCommand: ["effect-tsgo", "tsrs"],
          aiDocs: ["ai-docs/*"],
        });
        const schema = path.resolve(path.dirname(file), settings.$schema);
        expect(JSON.parse(yield* fs.readFileString(schema)).required).toEqual([
          "privateScope",
          "publicScope",
          "workspaces",
          "tsCompilerCommand",
          "aiDocs",
        ]);
      }),
    );

    it.effect("jsdoc check checks examples with the packed fragment", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const { root, rk } = yield* Consumer.Consumer;
        const dir = path.join(root, "packages/documented");
        yield* fs.makeDirectory(path.join(dir, "src"), { recursive: true });
        yield* fs.writeFileString(
          path.join(dir, "package.json"),
          JSON.stringify({ name: "@acme/documented", private: true, type: "module" }),
        );
        // The example's unused constant is an error here, unless the fragment allows it.
        yield* fs.writeFileString(
          path.join(dir, "tsconfig.json"),
          JSON.stringify({
            compilerOptions: {
              strict: true,
              noEmit: true,
              noUnusedLocals: true,
              moduleDetection: "force",
              types: [],
            },
          }),
        );
        yield* fs.writeFileString(
          path.join(dir, "src/one.ts"),
          "/**\n * ```ts\n * const shown = 1\n * ```\n */\nexport const one = 1;\n",
        );
        // The throwaway Repo installs no compiler, so it borrows this Repo's.
        const compiler = path.resolve(
          import.meta.dirname,
          "../../../node_modules/.bin/effect-tsgo",
        );
        const result = yield* rk(["jsdoc", "check", "--json", "--", compiler, "tsrs"]);
        expect(result).toMatchObject({ exitCode: 0 });
        expect(JSON.parse(result.stdout)).toMatchObject({
          checked: 1,
          packages: [{ packageName: "@acme/documented", examples: 1 }],
        });
      }),
    );

    it.effect("pkg add creates a package in the Repo, in the scope init set", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const { root, rk } = yield* Consumer.Consumer;
        // Every test shares the Repo, and this package's examples can't typecheck uninstalled.
        yield* Effect.addFinalizer(() =>
          fs.remove(path.join(root, "packages/widget"), { recursive: true }).pipe(Effect.ignore),
        );
        const result = yield* rk([
          "pkg",
          "add",
          "widget",
          "--template",
          "pkg-effect",
          "--visibility",
          "private",
          "--no-install",
          "--no-input",
        ]);
        expect(result).toMatchObject({ exitCode: 0 });
        const manifest = yield* fs.readFileString(path.join(root, "packages/widget/package.json"));
        expect(JSON.parse(manifest)).toMatchObject({ name: "@acme/widget", private: true });
        expect(yield* fs.exists(path.join(root, "packages/widget/src/index.ts"))).toBe(true);
      }),
    );
  });

  describe("rk ai-doc area add from node_modules", () => {
    it.effect("creates every file of an area, the empty ones included", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const { root, rk } = yield* Consumer.Consumer;
        const result = yield* rk([
          ...["ai-doc", "area", "add", "finance", "--purpose", "invoices and tax."],
          "--no-input",
        ]);
        expect(result).toMatchObject({ exitCode: 0, stderr: "" });
        const created = yield* fs.readDirectory(path.join(root, "work"), { recursive: true });
        expect(created).toEqual(
          expect.arrayContaining([
            "ROUTER.md",
            "GLOSSARY.md",
            "finance/_ai-docs/ROUTER.md",
            "finance/_ai-docs/GLOSSARY.md",
            "finance/_inbox/.gitkeep",
            "finance/_outbox/.gitkeep",
            "finance/_tmp/.gitkeep",
          ]),
        );
      }),
    );
  });

  describe("clikit's test support from node_modules", () => {
    it.effect("imports from @camocado/clikit/testing, and not from the root", () =>
      Effect.gen(function* () {
        const { node } = yield* Consumer.Consumer;
        const result = yield* node([
          "--input-type=module",
          "-e",
          [
            'const testing = await import("@camocado/clikit/testing");',
            'const root = await import("@camocado/clikit");',
            "console.log(JSON.stringify({",
            "  testDraft: typeof testing.TestDraft.layer,",
            '  inRoot: "TestDraft" in root,',
            "}));",
          ].join("\n"),
        ]);
        expect(result).toMatchObject({ exitCode: 0, stderr: "" });
        expect(JSON.parse(result.stdout)).toEqual({ testDraft: "function", inRoot: false });
      }),
    );
  });

  describe("repokit from node_modules", () => {
    it.effect("exports only rk", () =>
      Effect.gen(function* () {
        const { node } = yield* Consumer.Consumer;
        const result = yield* node([
          "--input-type=module",
          "-e",
          [
            'const root = await import("@camocado/repokit");',
            'const code = await import("@camocado/repokit/bin").catch((error) => error.code);',
            "console.log(JSON.stringify({ root: Object.keys(root), bin: code }));",
          ].join("\n"),
        ]);
        expect(result).toMatchObject({ exitCode: 0, stderr: "" });
        expect(JSON.parse(result.stdout)).toEqual({
          root: ["rk"],
          bin: "ERR_PACKAGE_PATH_NOT_EXPORTED",
        });
      }),
    );
  });

  describe("a read-only CLI on clikit-repo, from node_modules", () => {
    it.effect("finds the Repo's tools and packages, through a Draft layer", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const { root, node } = yield* Consumer.Consumer;
        const script = path.join(root, "read-repo.mjs");
        yield* fs.writeFileString(script, READ_REPO);
        const result = yield* node([script, root]);
        expect(result).toMatchObject({ exitCode: 0, stderr: "" });
        expect(JSON.parse(result.stdout)).toEqual({
          packageManager: "pnpm",
          root: { name: "consumer" },
        });
      }),
    );
  });

  describe("a file-changing CLI on clikit alone, from node_modules", () => {
    it.effect("edits a JSON file on the disk through the Draft", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const { root, node } = yield* Consumer.Consumer;
        const config = path.join(root, "config/settings.json");
        yield* fs.makeDirectory(path.dirname(config), { recursive: true });
        yield* fs.writeFileString(config, '{\n\t"name": "acme",\n\t"debug": true\n}\n');
        const script = path.join(root, "edit-config.mjs");
        yield* fs.writeFileString(script, EDIT_CONFIG);
        const result = yield* node([script, config]);
        expect(result).toMatchObject({ exitCode: 0, stderr: "" });
        expect(JSON.parse(result.stdout)).toEqual({
          dryRun: false,
          changes: [{ _tag: "Update", path: config }],
          runs: [],
          userRuns: [],
        });
        expect(yield* fs.readFileString(config)).toBe(
          '{\n\t"name": "acme",\n\t"debug": false\n}\n',
        );
      }),
    );
  });
});

/**
 * A script of a CLI built on CliKit alone: turns `debug` off in the
 * JSON file it is given, commits, and prints the Result as JSON.
 */
const EDIT_CONFIG = `
import { NodeServices } from "@effect/platform-node";
import { Draft, DryRun, Json } from "@camocado/clikit";
import { Effect, Layer } from "effect";

const [file] = process.argv.slice(2);
const program = Effect.gen(function* () {
  yield* Json.edit(file, (json) => ({ ...json, debug: false }));
  const draft = yield* Draft.Draft;
  return yield* draft.commit;
}).pipe(
  Effect.provideService(DryRun.DryRun, false),
  Effect.provide(Draft.layerFileSystem.pipe(Layer.provide(NodeServices.layer))),
);
console.log(JSON.stringify(await Effect.runPromise(program)));
`;

/**
 * A script of a CLI built on clikit-repo without repokit: prints the package
 * manager of the Repo it is given, and what its root is, as JSON.
 */
const READ_REPO = `
import { NodeServices } from "@effect/platform-node";
import { CliKit, Draft } from "@camocado/clikit";
import { Repo, Toolchain, VitePlus } from "@camocado/clikit-repo";
import { Effect, Layer } from "effect";

const [root] = process.argv.slice(2);
const program = Effect.gen(function* () {
  const { packageManager } = yield* Toolchain.Toolchain;
  const packages = yield* (yield* Repo.Repo).packages;
  const { name } = packages.find(({ patterns }) => patterns.length === 0).manifest;
  return { packageManager, root: { name } };
}).pipe(
  Effect.provide(
    Repo.layer.pipe(
      Layer.provideMerge(Toolchain.layer({ packageManagers: [VitePlus.pnpm] })),
      Layer.merge(Draft.layerFileSystem),
      Layer.provide(Layer.succeed(CliKit.Root, root)),
      Layer.provide(NodeServices.layer),
    ),
  ),
);
console.log(JSON.stringify(await Effect.runPromise(program)));
`;
