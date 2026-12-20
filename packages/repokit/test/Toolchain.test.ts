import { fileURLToPath } from "node:url";
import { NodeServices } from "@effect/platform-node";
import { expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path, Schema } from "effect";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Findings from "@camocado/clikit/Findings";
import * as Repo from "#src/internal/repo/repo";
import * as Settings from "#src/internal/repo/settings";
import { SETTINGS } from "./settings.ts";

/**
 * The one test on the real toolchain: `vp ls` resolving the repo
 * globs, and `vp fmt` over what a check writes. The root is reached through a
 * symlink, since macOS's /tmp is one and vp ls reports real paths.
 */

const RootManifest = Schema.fromJsonString(
  Schema.Struct({
    devEngines: Schema.Struct({
      packageManager: Schema.Struct({ name: Schema.Literal("pnpm"), version: Schema.String }),
    }),
  }),
);

/**
 * Which pnpm a fixture's Repo is on: this Repo's. Keeps fixtures off the registry: without a
 * version, `vp` looks up the latest pnpm there, and unless `onFail` is "ignore", pnpm looks up
 * the version it's given.
 */
const devEngines = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const text = yield* fs.readFileString(path.resolve(import.meta.dirname, "../../../package.json"));
  const { devEngines } = yield* Schema.decodeEffect(RootManifest)(text);
  return { packageManager: { ...devEngines.packageManager, onFail: "ignore" } };
});

const rootManifest = Effect.map(devEngines, (devEngines) =>
  JSON.stringify({
    name: "monorepo",
    private: true,
    devEngines,
  }),
);

const realRepo = (root: string) =>
  Repo.layerAt({
    root,
    templatesDir: fileURLToPath(new URL("../templates", import.meta.url)),
  }).pipe(Layer.provide(Repo.toolchain.pipe(Layer.provide(Layer.succeed(CliKit.Root, root)))));

/** Runs an Effect in the Repo at `root`, with a Draft over the disk. */
const inRealRepo =
  (root: string) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>) =>
    // oxlint-disable-next-line effecttsgo/strict-effect-provide -- each test has a Repo of its own, and nothing outlives the Effect
    Effect.provide(effect, Layer.merge(realRepo(root), Draft.layerFileSystem));

/** Writes `files` under `root`, each text by its path from there. */
const writeFiles = Effect.fnUntraced(function* (
  root: string,
  files: Readonly<Record<string, string>>,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  for (const [file, contents] of Object.entries(files)) {
    yield* fs.makeDirectory(path.dirname(path.join(root, file)), { recursive: true });
    yield* fs.writeFileString(path.join(root, file), contents);
  }
});

/** A temporary root for examples to be checked in, as a real path. */
const docsRoot = Effect.flatMap(FileSystem.FileSystem, (fs) =>
  Effect.flatMap(fs.makeTempDirectoryScoped({ prefix: "repokit-docs-" }), fs.realPath),
);

layer(NodeServices.layer)("Toolchain", (it) => {
  it.effect("fixes a repo opened through a symlink, then finds nothing to do", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const real = yield* fs.makeTempDirectoryScoped({ prefix: "repokit-toolchain-" });
      const files: Record<string, string> = {
        "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
        "package.json": yield* rootManifest,
        "packages/foo/package.json": JSON.stringify({
          name: "@acme/foo",
          exports: { ".": "./src/index.ts" },
        }),
      };
      yield* writeFiles(real, files);
      const link = `${real}-link`;
      yield* fs.symlink(real, link);
      yield* Effect.addFinalizer(() => fs.remove(link).pipe(Effect.ignore));

      yield* Effect.gen(function* () {
        const service = yield* Repo.Repo;
        expect((yield* service.removablePackages).map((listed) => listed.packageName)).toEqual([
          "@acme/foo",
        ]);
        const draft = yield* Draft.Draft;
        yield* service.check;
        const committed = yield* draft.commit;
        // Absolute under the real root, though the repo was opened through the link.
        expect(committed.changes).toEqual([
          {
            _tag: "Update",
            path: path.join(yield* fs.realPath(real), "packages/foo/package.json"),
          },
          {
            _tag: "Create",
            path: path.join(yield* fs.realPath(real), "packages/foo/tsconfig.build.json"),
          },
        ]);
        expect(service.root).toBe(yield* fs.realPath(real));
        const found = yield* (yield* Findings.Findings).reported;
        expect(new Set(found.map(({ fix }) => fix._tag))).toEqual(new Set(["Automatic"]));
        yield* service.check;
        expect((yield* draft.commit).changes).toEqual([]);
        expect(yield* (yield* Findings.Findings).reported).toEqual(found);
      }).pipe(
        Effect.provideServiceEffect(Findings.Findings, Findings.make),
        Effect.provideService(DryRun.DryRun, false),
        Effect.provideService(Settings.Current, SETTINGS),
        inRealRepo(link),
      );
    }),
  );

  it.effect("checks each example in its package, maps errors back, and leaves nothing behind", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* docsRoot;
      const greeter = [
        "/**",
        " * Greets.",
        " *",
        " * ```ts",
        ' * import { greet } from "@acme/a/Greeter"',
        " *",
        ' * const unused = greet("a")',
        " * ```",
        " *",
        " * ```ts",
        ' * import { hello } from "@acme/a/Greeter"',
        " * ```",
        " *",
        " * ```ts skip-check",
        " * notChecked(",
        " * ```",
        " */",
        "export const greet = (name: string): string => name;",
        "",
      ].join("\n");
      const util = [
        "/**",
        " * ```ts",
        ' * const n: number = "one"',
        " * ```",
        " */",
        "export const util = 1;",
        "",
      ].join("\n");
      const files: Record<string, string> = {
        "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
        "package.json": yield* rootManifest,
        "packages/a/package.json": JSON.stringify({
          name: "@acme/a",
          type: "module",
          exports: { "./*": "./src/*.ts" },
        }),
        "packages/a/tsconfig.json": JSON.stringify({
          compilerOptions: {
            strict: true,
            noEmit: true,
            module: "nodenext",
            moduleResolution: "nodenext",
            allowImportingTsExtensions: true,
            noUnusedLocals: true,
            types: [],
          },
          include: ["src/**/*.ts"],
        }),
        "packages/a/src/Greeter.ts": greeter,
        "packages/a/src/deep/internal/Util.ts": util,
        "packages/a/.rk-docs-old/example-1.ts": "left by a killed run",
      };
      yield* writeFiles(root, files);
      // As an install would link it: this Repo's own effect-tsgo, whose shim follows the link.
      yield* fs.makeDirectory(path.join(root, "node_modules/.bin"), { recursive: true });
      yield* fs.symlink(
        path.resolve(import.meta.dirname, "../../../node_modules/.bin/effect-tsgo"),
        path.join(root, "node_modules/.bin/effect-tsgo"),
      );

      const checked = yield* Effect.flatMap(Repo.Repo, (repo) =>
        repo.checkExamples({ compiler: ["effect-tsgo", "tsrs"] }),
      ).pipe(inRealRepo(root));
      expect(checked.packages).toEqual([
        { packageName: "@acme/a", packagePath: path.join(root, "packages/a"), examples: 3 },
      ]);
      expect(
        checked.failures.map(({ path: file, line, code }) => ({
          file: path.relative(root, file),
          line,
          code,
        })),
      ).toEqual([
        { file: "packages/a/src/Greeter.ts", line: 11, code: "TS2305" },
        { file: "packages/a/src/deep/internal/Util.ts", line: 3, code: "TS2322" },
      ]);
      const left = yield* fs.readDirectory(path.join(root, "packages/a"));
      expect(left.filter((entry) => entry.startsWith(".rk-docs-"))).toEqual([]);
    }),
  );

  it.effect("when the compiler can't run, fails naming it, and still leaves nothing behind", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* docsRoot;
      const files: Record<string, string> = {
        "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
        "package.json": yield* rootManifest,
        "packages/a/package.json": JSON.stringify({ name: "@acme/a", type: "module" }),
        "packages/a/tsconfig.json": JSON.stringify({ include: ["src/**/*.ts"] }),
        "packages/a/src/A.ts": "/**\n * ```ts\n * const a = 1\n * ```\n */\nexport const a = 1;\n",
      };
      yield* writeFiles(root, files);
      // A compiler no Repo has, wherever the tests run: pnpm exec fails before any check.
      const error = yield* Effect.flatMap(Repo.Repo, (repo) =>
        repo.checkExamples({ compiler: ["no-such-compiler"] }),
      ).pipe(inRealRepo(root), Effect.flip);
      expect(error).toMatchObject({ _tag: "CompilerFailed", compiler: "no-such-compiler" });
      expect(error.message).toMatch(/^no-such-compiler exited [1-9]\d* .*is it installed\?/);
      const left = yield* fs.readDirectory(path.join(root, "packages/a"));
      expect(left.filter((entry) => entry.startsWith(".rk-docs-"))).toEqual([]);
    }),
  );
});
