/**
 * The `ts` examples in the doc comments of every package's `src/`, type-checked
 * as code in the package they document.
 */
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as CompilerRun from "./CompilerRun.ts";
import * as DocExamples from "./internal/docExamples.ts";
import { fileSystemFailed } from "./internal/fileSystem.ts";
import * as Fragments from "./internal/fragments.ts";
import * as SourceFiles from "./internal/sourceFiles.ts";
import * as Members from "./Members.ts";
import type * as TsCompiler from "./TsCompiler.ts";

/** A package whose `src/` has examples in its doc comments, with how many. */
export const PackageExamples = Schema.Struct({
  /** Its `package.json` name. */
  packageName: Schema.String,
  /** Absolute. */
  packagePath: Schema.String,
  /** How many examples it has. */
  examples: Schema.Int,
});
/** A package whose `src/` has examples in its doc comments, with how many. */
export interface PackageExamples extends Schema.Schema.Type<typeof PackageExamples> {}

/** What `check` found. */
export interface Checked {
  /** Each package with examples. */
  readonly packages: ReadonlyArray<PackageExamples>;
  /** Every error in them, in file and line order; none when every example typechecks. */
  readonly failures: ReadonlyArray<CompilerRun.CompilerError>;
}

/** What the folder a package's examples are written to, inside the package, starts with. */
const FOLDER_PREFIX = ".rk-docs-";

/** The file the example at `index` is written to. */
const fileOf = (index: number) => `example-${index + 1}.ts`;

/** Removes what a run killed outright left in the package in `dir`. */
const removeLeftovers = Effect.fnUntraced(function* (dir: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  for (const entry of yield* fs
    .readDirectory(dir)
    .pipe(fileSystemFailed({ operation: "read", path: dir }))) {
    if (entry.startsWith(FOLDER_PREFIX)) {
      const left = path.join(dir, entry);
      yield* fs
        .remove(left, { recursive: true, force: true })
        .pipe(fileSystemFailed({ operation: "remove", path: left }));
    }
  }
});

/** The examples in one package's `src/`, checked; none when it has no `src/` or `tsconfig.json`. */
const checkPackage = Effect.fn("Examples.checkPackage")(function* (options: {
  readonly root: string;
  /** The package's folder, absolute. */
  readonly dir: string;
  readonly compiler: TsCompiler.CompilerCommand;
}) {
  const { root, dir, compiler } = options;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const src = path.join(dir, "src");
  const config = path.join(dir, "tsconfig.json");
  const checkable =
    (yield* fs.exists(src).pipe(fileSystemFailed({ operation: "stat", path: src }))) &&
    (yield* fs.exists(config).pipe(fileSystemFailed({ operation: "stat", path: config })));
  if (!checkable) {
    return { examples: 0, failures: [] };
  }
  yield* removeLeftovers(dir);
  const sources = yield* SourceFiles.textsIn({
    dir: src,
    prune: new Set(["node_modules"]),
    extensions: [".ts"],
  });
  const examples = [...sources].flatMap(([file, text]) =>
    DocExamples.examplesIn(text).map((example): DocExamples.Written => ({
      source: path.join(src, file),
      example,
    })),
  );
  if (examples.length === 0) {
    return { examples: 0, failures: [] };
  }
  const { folder, project, errors } = yield* CompilerRun.run({
    root,
    compiler,
    check: "jsdoc check",
    // In the package, so an example's imports resolve as the package's own do.
    directory: dir,
    prefix: FOLDER_PREFIX,
    files: Object.fromEntries(examples.map(({ example }, index) => [fileOf(index), example.code])),
    // Its own compilerOptions override those of the config it extends.
    tsconfig: {
      extends: config,
      compilerOptions: Fragments.examplesCompilerOptions,
      include: ["example-*.ts"],
    },
  });
  const written = new Map(examples.map((one, index) => [path.join(folder, fileOf(index)), one]));
  return {
    examples: examples.length,
    failures: DocExamples.atSource({ errors, written, project, config }),
  };
});

/**
 * Type-checks the examples of every package with `compiler`, each as a file in
 * its own package, with the package's `tsconfig.json` and the compiler options
 * examples need. Writes nothing that outlives the check.
 */
export const check = Effect.fn("Examples.check")(function* (options: {
  /** The Repo's tsc-compatible compiler, such as `["effect-tsgo", "tsrs"]`. */
  readonly compiler: TsCompiler.CompilerCommand;
}) {
  const { compiler } = options;
  const path = yield* Path.Path;
  const { root, all } = yield* Members.Members;
  const members = yield* all;
  const checked = yield* Effect.forEach(
    members,
    (member) =>
      Effect.map(checkPackage({ root, dir: member.dir, compiler }), (result) => ({
        member,
        ...result,
      })),
    { concurrency: 4 },
  );
  const withExamples = checked.filter((one) => one.examples > 0);
  return {
    packages: withExamples.map(({ member, examples }) => ({
      packageName: member.manifest.name ?? path.relative(root, member.dir),
      packagePath: member.dir,
      examples,
    })),
    failures: withExamples
      .flatMap((one) => one.failures)
      // By code point, not locale, so the order is the same on every machine.
      .sort(
        (a, b) =>
          (a.path < b.path ? -1 : a.path > b.path ? 1 : 0) ||
          a.line - b.line ||
          a.column - b.column,
      ),
  } satisfies Checked;
});
