/**
 * A Repo held in memory, for testing the commands that work in one: the real
 * `Repo`, planners and refusals included, so what a command asks for is what
 * changes. Only what reaches past the Draft is given: the Toolchain, and the
 * templates read from disk.
 */
import { readFileSync } from "node:fs";
import * as CliKit from "@camocado/clikit/CliKit";
import { Repo as LibraryRepo } from "@camocado/clikit-repo";
import type * as Template from "@camocado/clikit-repo/Template";
import { Effect, FileSystem, Layer, Path } from "effect";
import * as Members from "#src/internal/repo/members";
import * as Repo from "#src/internal/repo/repo";
import * as RepoError from "#src/internal/repo/repo-error";
import * as TestToolchain from "./TestToolchain.ts";

export const ROOT = "/repo";
const TEMPLATES = `${ROOT}/packages/repokit/templates`;
const PACKAGE_TEMPLATES = `${TEMPLATES}/pkg`;
const BUILD_TEMPLATES = `${TEMPLATES}/build`;

/** A file of the build templates repokit ships, as it is on the real disk. */
export const buildTemplate = (file: "bin.mjs" | "vite.config.ts" | "rk.pack.ts") =>
  readFileSync(new URL(`../templates/build/${file}`, import.meta.url), "utf8");

/** The build templates, where the Repo in memory has repokit's templates. */
export const BUILD: Readonly<Record<string, string>> = Object.fromEntries(
  (["bin.mjs", "vite.config.ts", "rk.pack.ts"] as const).map((file) => [
    `${BUILD_TEMPLATES}/${file}`,
    buildTemplate(file),
  ]),
);

/**
 * A public CLI's files in `packages/<folder>`, already as `pkg check` wants
 * them, run as `<folder>`.
 */
export const publicCli = (folder: string, json: object = {}) => ({
  [`${ROOT}/packages/${folder}/package.json`]: JSON.stringify({
    name: `@acme/${folder}`,
    bin: { [folder]: `./bin/${folder}.mjs` },
    files: [
      `bin/${folder}.mjs`,
      "dist/bin.mjs",
      "dist/bin.mjs.map",
      "THIRD_PARTY_NOTICES.md",
      "src/**/*.ts",
    ],
    exports: { "./package.json": "./package.json" },
    imports: { "#src/*": "./src/*.ts" },
    scripts: { build: "vp pack", dev: "vp pack --watch --no-clean" },
    publishConfig: { access: "public" },
    engines: { node: ">=26" },
    ...json,
  }),
  [`${ROOT}/packages/${folder}/bin/${folder}.mjs`]: buildTemplate("bin.mjs"),
  [`${ROOT}/packages/${folder}/rk.pack.ts`]: buildTemplate("rk.pack.ts"),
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
export const INSTALLED_COMPILER: Readonly<Record<string, string>> = {
  [`${ROOT}/package.json`]: JSON.stringify({
    name: "monorepo",
    private: true,
    devDependencies: { "@effect/tsgo": "1.0.0", tsrs: "1.0.0" },
  }),
  [`${ROOT}/node_modules/.bin/effect-tsgo`]: "#!/bin/sh\n",
  [`${ROOT}/node_modules/.bin/tsrs`]: "#!/bin/sh\n",
};

/**
 * The root, its compiler installed, and two templates, each with a file of
 * its own, beside the build templates.
 */
export const EMPTY: Readonly<Record<string, string>> = {
  ...INSTALLED_COMPILER,
  ...BUILD,
  [`${PACKAGE_TEMPLATES}/pkg-bare/package.json`]: JSON.stringify({
    name: "@repo/pkg-bare",
    private: true,
  }),
  [`${PACKAGE_TEMPLATES}/pkg-bare/bare.ts`]: "export {};\n",
  [`${PACKAGE_TEMPLATES}/pkg-effect/package.json`]: JSON.stringify({
    name: "@repo/pkg-effect",
    private: true,
  }),
  [`${PACKAGE_TEMPLATES}/pkg-effect/src/index.ts`]: "export {};\n",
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

/** The templates `pkg add` copies in `files`, by name. */
const templatesIn = (files: Readonly<Record<string, string>>) => {
  const found = new Map<string, Map<string, string>>();
  for (const [file, text] of Object.entries(files)) {
    if (file.startsWith(`${PACKAGE_TEMPLATES}/`)) {
      const [name = "", ...inside] = file.slice(PACKAGE_TEMPLATES.length + 1).split("/");
      found.set(name, (found.get(name) ?? new Map<string, string>()).set(inside.join("/"), text));
    }
  }
  return found;
};

export interface Options extends Pick<TestToolchain.Options, "format" | "patterns"> {
  /** Each file, absolute: the same ones the run's Draft holds. */
  readonly files: Readonly<Record<string, string>>;
  /** Those of `files` git ignores, each absolute. */
  readonly ignored?: ReadonlyArray<string>;
}

/** The `Repo` of `files`, at `/repo`. */
export const make = Effect.fnUntraced(function* (options: Options) {
  const { files, ignored = [], ...toolchain } = options;
  const members = Object.keys(files)
    .filter((file) => file.endsWith("/package.json") && !file.startsWith(TEMPLATES))
    .map((file) => file.slice(ROOT.length + 1, -"/package.json".length) || ".");
  const templates = templatesIn(files);
  const service = yield* Repo.make({
    templatesDir: TEMPLATES,
    keptFiles: Effect.succeed(
      Object.keys(files)
        .filter((file) => !ignored.includes(file))
        .map((file) => file.slice(ROOT.length + 1)),
    ),
  }).pipe(
    Effect.provide(
      Members.layer({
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
      ),
    ),
  );
  return Repo.Repo.of({
    ...service,
    templates: Effect.succeed([...templates.keys()].sort()),
    template: (name) => {
      const found = templates.get(name);
      return found === undefined
        ? Effect.fail(
            new RepoError.UnknownTemplate({ template: name, available: [...templates.keys()] }),
          )
        : Effect.succeed({
            dir: `${PACKAGE_TEMPLATES}/${name}`,
            files: found,
            skipped: [],
          } satisfies Template.Template);
    },
  });
});
