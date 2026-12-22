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
import * as Members from "#src/repo/Members";
import * as Model from "#src/repo/Model";
import * as Repo from "#src/repo/Repo";
import * as Starters from "#src/repo/Starters";
import skillTemplate from "../../templates/skills/camocado-toolbox/SKILL.md?raw";
import * as TestToolchain from "./testToolchain.ts";

export const ROOT = "/repo";
/** Outside the Repo, as an installed repokit's are: no check of the Repo reads them. */
export const TEMPLATES = "/repokit/templates";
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

/** Where rk writes the toolbox skill, from the root. */
export const SKILL = ".agents/skills/camocado-toolbox/SKILL.md";

/** The toolbox skill repokit ships, in its templates and, as rk writes it, in the Repo. */
export const TOOLBOX_SKILL: Readonly<Record<string, string>> = {
  [`${TEMPLATES}/skills/camocado-toolbox/SKILL.md`]: skillTemplate,
  [`${ROOT}/${SKILL}`]: skillTemplate,
};

/** The router of `@acme/<folder>`'s Usage docs. */
const usageDocs = (folder: string) => `# @acme/${folder}\n\n<!-- router -->\n<!-- /router -->\n`;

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
    scripts: { build: "vp pack", dev: "vp pack --watch --no-clean" },
    devDependencies: { "@camocado/clikit": "^0.0.0" },
    publishConfig: { access: "public" },
    engines: { node: ">=26" },
    ...json,
  }),
  [`${ROOT}/packages/${folder}/ai-docs/+router.md`]: usageDocs(folder),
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
      build: "(rm -rf ./dist && tsrs -b tsconfig.build.json)",
      dev: "tsrs -b tsconfig.build.json --watch",
    },
    publishConfig: { access: "public" },
    engines: { node: ">=26" },
    ...options.json,
  }),
  [`${ROOT}/packages/${folder}/ai-docs/+router.md`]: usageDocs(folder),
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

/** The root, its compiler installed and its toolbox skill current, beside repokit's templates. */
export const EMPTY: Readonly<Record<string, string>> = {
  ...INSTALLED_COMPILER,
  ...BUILD,
  ...TOOLBOX_SKILL,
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
        // `.claude/skills` leads to `.agents/skills`: another link needs a real disk.
        realPath: (file) =>
          Effect.succeed(file.replace(`${ROOT}/.claude/skills`, `${ROOT}/.agents/skills`)),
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
        .filter((file) => file.startsWith(`${ROOT}/`) && !ignored.includes(file))
        .map((file) => file.slice(ROOT.length + 1)),
    ),
  }).pipe(Effect.provideContext(services));
  return { service, toolchain: Context.get(services, TestToolchain.TestToolchain) };
});

/** An existing package as a person names it: its package.json name. */
export const ref = (value: string) => Model.PackageRef.make(value);
/** A new package's package.json name, decoded as `pkg add` decodes it. */
export const newName = (value: string) => Effect.runSync(Model.decodeNewPackageName(value));
