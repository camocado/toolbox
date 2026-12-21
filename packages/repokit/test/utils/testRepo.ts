/* oxlint-disable camocado/no-internal-imports -- It builds the real Repo service and its Starters, which are repokit's own, for the command tests to run over. */
/**
 * A Repo held in memory, for testing the commands that work in one: the real
 * `Repo`, planners and refusals included, so what a command asks for is what
 * changes. Only what reaches past the Draft is given: the Toolchain, and the
 * Starters read from disk.
 */
/// <reference types="vite-plus/client" />
import { fileURLToPath } from "node:url";
import * as CliKit from "@camocado/clikit/CliKit";
import * as LibraryRepo from "@camocado/clikit/repo/Repo";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Members from "#src/internal/repo/members";
import * as Model from "#src/internal/repo/model";
import * as Repo from "#src/internal/repo/repo";
import * as Starters from "#src/internal/repo/starters";
import * as TestToolchain from "./testToolchain.ts";

export const ROOT = "/repo";
const TEMPLATES = `${ROOT}/packages/repokit/templates`;
const BUILD_TEMPLATES = `${TEMPLATES}/build`;

/** The build templates repokit ships, as they are on the real disk: Vite reads them in. */
const BUILD_TEMPLATES_TEXT = import.meta.glob<string>("../../templates/build/*", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** A file of the build templates repokit ships, as it is on the real disk. */
export const buildTemplate = (file: "bin.mjs" | "vite.config.ts") => {
  const text = BUILD_TEMPLATES_TEXT[`../../templates/build/${file}`];
  if (text === undefined) throw new Error(`repokit ships no build template ${file}`);
  return text;
};

/** The build templates, where the Repo in memory has repokit's templates. */
export const BUILD: Readonly<Record<string, string>> = Object.fromEntries(
  (["bin.mjs", "vite.config.ts"] as const).map((file) => [
    `${BUILD_TEMPLATES}/${file}`,
    buildTemplate(file),
  ]),
);

/** What copies the Usage docs of the package in `packages/<folder>`, as its build runs it first. */
const copyUsageDocs = (folder: string) =>
  `rm -rf ./ai-docs && cp -R ../../ai-docs/${folder}/usage ./ai-docs`;

/** The build `pkg check` wants of a public CLI in `packages/<folder>`. */
export const cliBuild = (folder: string) => `(${copyUsageDocs(folder)} && vp pack)`;

/** The build `pkg check` wants of a public Library in `packages/<folder>`, with the compiler the test settings name. */
export const libraryBuild = (folder: string, compiler = "tsrs") =>
  `(rm -rf ./dist && ${copyUsageDocs(folder)} && ${compiler} -b tsconfig.build.json)`;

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
      "ai-docs/",
    ],
    exports: { "./package.json": "./package.json" },
    imports: { "#src/*": "./src/*.ts" },
    scripts: { build: cliBuild(folder), dev: "vp pack --watch --no-clean" },
    devDependencies: { "@camocado/clikit": "^0.0.0" },
    publishConfig: { access: "public" },
    engines: { node: ">=26" },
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
      "ai-docs/",
    ],
    exports: { "./package.json": "./package.json", ".": "./dist/index.js" },
    imports: { "#src/*": "./src/*.ts" },
    // The compiler the test settings name.
    scripts: {
      build: libraryBuild(folder),
      dev: "tsrs -b tsconfig.build.json --watch",
    },
    publishConfig: { access: "public" },
    engines: { node: ">=26" },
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

/** The compiler and effect-tsgo, as a root lists them and an install puts their bins. */
const INSTALLED_COMPILER: Readonly<Record<string, string>> = {
  [`${ROOT}/package.json`]: JSON.stringify({
    name: "monorepo",
    private: true,
    devDependencies: { "@effect/tsgo": "1.0.0", tsrs: "1.0.0" },
  }),
  [`${ROOT}/node_modules/.bin/effect-tsgo`]: "#!/bin/sh\n",
  [`${ROOT}/node_modules/.bin/tsrs`]: "#!/bin/sh\n",
};

/** The root, its compiler installed, beside the build templates. */
export const EMPTY: Readonly<Record<string, string>> = {
  ...INSTALLED_COMPILER,
  ...BUILD,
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
  cli: [
    "src/bin.ts",
    "src/internal/cli.ts",
    "src/internal/commands/greet.ts",
    "test/commands.test.ts",
  ],
} satisfies Record<Model.NewKind, ReadonlyArray<string>>;

/** The Starter for `kind`, read from the real disk as repokit reads it. */
const starter = (kind: Model.NewKind) =>
  Starters.read({
    templatesDir: fileURLToPath(new URL("../../templates", import.meta.url)),
    kind,
  });

export interface Options extends Pick<TestToolchain.Options, "format" | "patterns"> {
  /** Each file, absolute: the same ones the run's Draft holds. */
  readonly files: Readonly<Record<string, string>>;
  /** Those of `files` git ignores, each absolute. */
  readonly ignored?: ReadonlyArray<string>;
}

/** The `Repo` of `files`, at `/repo`, and the Toolchain it runs, which records what it was asked. */
export const make = Effect.fnUntraced(function* (options: Options) {
  const { files, ignored = [], ...toolchain } = options;
  // Starters are on the real disk, not the one below that holds only `files`.
  const disk = yield* Effect.context<FileSystem.FileSystem | Path.Path>();
  const members = Object.keys(files)
    .filter((file) => file.endsWith("/package.json"))
    .map((file) => file.slice(ROOT.length + 1, -"/package.json".length) || ".");
  // Built in the test's scope: the Repo given back goes on using these services.
  const services = yield* Members.layer({
    templatesDir: TEMPLATES,
    sources: Effect.succeed(Object.keys(files)),
  }).pipe(
    Layer.provide(LibraryRepo.layer),
    Layer.provideMerge(TestToolchain.layer({ ...toolchain, root: ROOT, members })),
    Layer.provide(Layer.succeed(CliKit.Root, ROOT)),
    Layer.provideMerge(
      FileSystem.layerNoop({
        realPath: Effect.succeed,
        exists: (file) => Effect.succeed(file in files),
      }),
    ),
    Layer.provideMerge(Path.layer),
    Layer.build,
  );
  const service = yield* Repo.make({
    starter: (kind) => Effect.provideContext(starter(kind), disk),
    keptFiles: Effect.succeed(
      Object.keys(files)
        .filter((file) => !ignored.includes(file))
        .map((file) => file.slice(ROOT.length + 1)),
    ),
  }).pipe(Effect.provideContext(services));
  return { service, toolchain: Context.get(services, TestToolchain.TestToolchain) };
});

/** An existing package as a person names it: its package.json name. */
export const ref = (value: string) => Model.PackageRef.make(value);
/** A new package's package.json name, decoded as `pkg add` decodes it. */
export const newName = (value: string) => Effect.runSync(Model.decodeNewPackageName(value));
