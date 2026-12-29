/**
 * A Repo held in memory, for testing the commands that work in one, and the
 * planners below them. It is built with `rk`'s own layer over the Toolchain, so the
 * real services, planners and refusals are what a test drives. Only the disk, git and
 * the Toolchain are fakes. The files repokit ships are there with their real
 * text, and the parser of a source file's comments is the real one.
 */
/// <reference types="vite-plus/client" />
import { fileURLToPath } from "node:url";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import * as TestFileSystem from "@camocado/clikit/testing/TestFileSystem";
import * as TestGit from "@camocado/clikit/testing/TestGit";
import * as TestToolchain from "@camocado/clikit/testing/TestToolchain";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Model from "#src/repo/Model";
import * as Services from "#src/repo/Services";
import * as SourceComments from "#src/repo/SourceComments";

export const ROOT = "/repo";

/** The files repokit copies, by path from its `templates/`, as they are on the real disk: Vite reads them in. */
const TEMPLATES = Object.fromEntries(
  Object.entries(
    import.meta.glob<string>("../../templates/**/*", {
      query: "?raw",
      import: "default",
      eager: true,
    }),
  ).map(([file, text]) => [file.slice("../../templates/".length), text]),
);

/** A file of the build templates repokit ships, as it is on the real disk. */
export const buildTemplate = (file: "bin.mjs" | "vite.config.ts") => {
  const text = TEMPLATES[`build/${file}`];
  if (text === undefined) throw new Error(`repokit ships no build template ${file}`);
  return text;
};

/**
 * A public CLI's files in `packages/<folder>`, already as `pkg check` wants
 * them, run as `<folder>`.
 */
export const publicCli = (folder: string, json: object = {}) => ({
  [`${ROOT}/packages/${folder}/package.json`]: JSON.stringify({
    name: `@acme/${folder}`,
    bin: { [folder]: "./bin/bin.mjs" },
    files: [
      "bin/bin.mjs",
      "dist/bin.mjs",
      "dist/bin.mjs.map",
      "THIRD_PARTY_NOTICES.md",
      "src/**/*.ts",
    ],
    exports: { "./package.json": "./package.json" },
    imports: { "#src/*": "./src/*.ts" },
    scripts: { build: "vp pack", dev: "vp pack --watch --no-clean" },
    devDependencies: { "@camocado/clikit": "^0.0.0" },
    publishConfig: { access: "public" },
    engines: { node: ">=26.14" },
    ...json,
  }),
  [`${ROOT}/packages/${folder}/bin/bin.mjs`]: buildTemplate("bin.mjs"),
  [`${ROOT}/packages/${folder}/vite.config.ts`]: buildTemplate("vite.config.ts"),
});

/** Compiler options a clean Library build needs. */
export const libraryCompilerOptions = {
  noEmit: false,
  rootDir: "src",
  outDir: "dist",
  declaration: true,
  declarationMap: true,
  stripInternal: true,
  sourceMap: true,
  inlineSourceMap: false,
  emitDeclarationOnly: false,
  tsBuildInfoFile: "dist/tsconfig.build.tsbuildinfo",
};

/**
 * A public Library's files in `packages/<folder>`, already as `pkg check`
 * wants them.
 */
export const publicPackage = (
  folder: string,
  options: {
    /** More of its `package.json`. */
    readonly json?: object;
    /** The folders of the packages its build config references. */
    readonly references?: ReadonlyArray<string>;
  } = {},
) => ({
  [`${ROOT}/packages/${folder}/package.json`]: JSON.stringify({
    name: `@acme/${folder}`,
    files: [
      "src/**/*.ts",
      "dist/**/*.js",
      "dist/**/*.js.map",
      "dist/**/*.d.ts",
      "dist/**/*.d.ts.map",
    ],
    exports: { "./package.json": "./package.json", ".": "./dist/index.js" },
    imports: { "#src/*": "./src/*.ts" },
    // The compiler the test settings name.
    scripts: {
      build: "(rm -rf ./dist && tsrs -b tsconfig.build.json)",
      dev: "tsrs -b tsconfig.build.json --watch",
    },
    publishConfig: { access: "public" },
    engines: { node: ">=26.14" },
    ...options.json,
  }),
  [`${ROOT}/packages/${folder}/tsconfig.build.json`]: JSON.stringify({
    compilerOptions: libraryCompilerOptions,
    references: (options.references ?? []).map((to) => ({
      path: `../${to}/tsconfig.build.json`,
    })),
  }),
});

/** A private package's `package.json` in `packages/<folder>`. */
export const privatePackage = (folder: string, json: object = {}) => ({
  [`${ROOT}/packages/${folder}/package.json`]: JSON.stringify({
    name: `@repo/${folder}`,
    private: true,
    ...json,
  }),
});

/** The root alone, listing the compiler and effect-tsgo, with their bins where an install puts them. */
export const EMPTY: Readonly<Record<string, string>> = {
  [`${ROOT}/package.json`]: JSON.stringify({
    name: "monorepo",
    private: true,
    devDependencies: { "@effect/tsgo": "1.0.0", tsrs: "1.0.0" },
  }),
  [`${ROOT}/node_modules/.bin/effect-tsgo`]: "#!/bin/sh\n",
  [`${ROOT}/node_modules/.bin/tsrs`]: "#!/bin/sh\n",
};

/**
 * `@acme/a` and `@acme/b`, public Libraries, and `@repo/foo`, private: none
 * depends on another.
 */
export const PACKAGES: Readonly<Record<string, string>> = {
  ...EMPTY,
  ...publicPackage("a"),
  ...publicPackage("b"),
  ...privatePackage("foo"),
};

/** The files of each Starter repokit ships, by path from the package's folder, in the order it reads them. */
export const STARTER_FILES = {
  library: [
    "src/Greeter.ts",
    "src/index.ts",
    "src/internal/format.ts",
    "test/Greeter.test.ts",
    "test/fixtures/sample.json",
  ],
  cli: ["src/Cli.ts", "src/bin.ts", "src/commands/Greet.ts", "test/commands.test.ts"],
} satisfies Record<Model.NewKind, ReadonlyArray<string>>;

/**
 * A Repo in memory: its files, and how its Toolchain answers.
 */
export interface Options extends Pick<TestToolchain.Options, "exec"> {
  /**
   * Each file, absolute. Each `package.json` is a package's, and what a
   * `.gitignore` among them names is ignored.
   */
  readonly files: Readonly<Record<string, string>>;
  /** Its root, absolute, as the `Path` it is given writes one; `/repo` unless given. */
  readonly root?: string;
  /**
   * The Workspace patterns in its `pnpm-workspace.yaml`, unless `files` has one;
   * `apps/*` and `packages/*` unless given.
   */
  readonly patterns?: ReadonlyArray<string>;
}

/** A `pnpm-workspace.yaml` with `patterns`. */
const workspaceFile = (patterns: ReadonlyArray<string>) =>
  // JSON is YAML, and quotes what YAML would read as something else, such as `!`.
  `packages: ${JSON.stringify(patterns)}\n`;

/** Where an install puts the files repokit copies, in the Repo at `root`. */
export const templatesIn = (root: string) =>
  Effect.map(Path.Path, (path) => path.join(root, "node_modules/@camocado/repokit/templates"));

/** Vite's own parser, from the repo these tests are in: a native module, which no Repo in memory can hold. */
const parser = SourceComments.layer.pipe(
  Layer.provide(Layer.succeed(CliKit.Root, fileURLToPath(new URL("../../../..", import.meta.url)))),
);

/** The folder of each package but the root, given every file by its path from the root. */
export const packagesIn = (path: Path.Path, files: ReadonlyArray<string>) =>
  files
    .filter((file) => path.basename(file) === "package.json")
    .map((file) => path.dirname(file))
    .filter((dir) => dir !== ".");

/**
 * The Repo of `files`, on `rk`'s own layer over the Toolchain, and all it stands on: the
 * Draft and Effect's `FileSystem` over the same files, git, and the Toolchain
 * that records what it was asked.
 *
 * repokit's templates are where an install puts them, so git ignores them, as in
 * any Repo that has repokit as a dependency.
 */
export const layer = ({
  files,
  root = ROOT,
  patterns = ["apps/*", "packages/*"],
  ...tools
}: Options) =>
  Effect.gen(function* () {
    const path = yield* Path.Path;
    const templatesDir = yield* templatesIn(root);
    const templates = Object.entries(TEMPLATES).map(([file, text]) => [
      path.join(templatesDir, file),
      text,
    ]);
    const packages = packagesIn(
      path,
      Object.keys(files).map((file) => path.relative(root, file)),
    );
    return Services.layerOnToolchain({ templatesDir }).pipe(
      Layer.provideMerge(
        Layer.mergeAll(TestToolchain.layer({ ...tools, packages }), TestGit.layer, parser),
      ),
      Layer.provideMerge(Draft.layerFileSystem),
      Layer.provideMerge(
        TestFileSystem.layer({
          files: {
            ...Object.fromEntries(templates),
            [path.join(root, "pnpm-workspace.yaml")]: workspaceFile(patterns),
            ...files,
          },
        }),
      ),
      Layer.provide(Layer.succeed(CliKit.Root, root)),
    );
  }).pipe(
    Layer.unwrap,
    // Only the templates, which are there, could fail it.
    Layer.orDie,
    // Effect builds a constant layer, such as the Draft's, once for all it is given to: without
    // `fresh`, a Repo built inside a block that has another would share that one's.
    Layer.fresh,
  );

/** An existing package as a person names it: its package.json name. */
export const ref = (value: string) => Model.PackageRef.make(value);
/** A new package's package.json name, decoded as `pkg add` decodes it. */
export const newName = (value: string) => Effect.runSync(Model.decodeNewPackageName(value));
