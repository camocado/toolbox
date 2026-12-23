/**
 * The declarations public Libraries ship, type-checked as a strict consumer
 * reads them.
 *
 * A build with `stripInternal` leaves what is marked `@internal` out of the
 * `.d.ts` files it writes, and passes even when a public declaration names it.
 * Whoever installs the package gets the error, or `any` under `skipLibCheck`.
 * Only the compiler, over the built files, shows every such name, an inferred
 * type's included.
 */
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Toolchain from "@camocado/clikit/repo/Toolchain";
import * as DocExamples from "./internal/docExamples.ts";
import { fileSystemFailed } from "./internal/fileSystem.ts";
import * as SourceFiles from "./internal/sourceFiles.ts";
import * as Packages from "./Packages.ts";
import * as RepoError from "./RepoError.ts";
import type * as TsCompiler from "./TsCompiler.ts";

/** A public Library that has been built, with how many declaration files it has. */
export const PackageDeclarations = Schema.Struct({
  /** Its `package.json` name. */
  packageName: Schema.String,
  /** Absolute. */
  packagePath: Schema.String,
  /** How many declaration files its `dist/` has. */
  declarations: Schema.Int,
});
/** A public Library that has been built, with how many declaration files it has. */
export interface PackageDeclarations extends Schema.Schema.Type<typeof PackageDeclarations> {}

/** What `check` found. */
export interface Checked {
  /** Each public Library with declarations in its `dist/`. */
  readonly packages: ReadonlyArray<PackageDeclarations>;
  /** The `package.json`, absolute, of each public Library with none: it isn't built. */
  readonly unbuilt: ReadonlyArray<string>;
  /** Every error in the declarations, as the compiler reports it. */
  readonly failures: ReadonlyArray<RepoError.CompilerError>;
}

/** The compiler options of a consumer that checks the packages it installs. */
const CONSUMER_OPTIONS = {
  target: "es2025",
  module: "nodenext",
  strict: true,
  noEmit: true,
  skipLibCheck: false,
};

/** The errors for a name a module or namespace doesn't export, which each quote the name. */
const NOT_EXPORTED = /^TS(?:2305|2614|2694|2724)$/;

/**
 * The name a failure says a module doesn't export. The build type-checked
 * against the sources, so it is there, and the likely reason it isn't in the
 * declarations is that it is marked `@internal`. `undefined` for any other
 * error.
 */
export const leftOut = ({ code, message }: RepoError.CompilerError): string | undefined =>
  NOT_EXPORTED.test(code) ? /exported member (?:named )?'([^']+)'/.exec(message)?.[1] : undefined;

/**
 * Type-checks the `.d.ts` files in the `dist/` of every public Library with
 * `compiler`, all in one run. An error in a file that isn't one of them, such
 * as a dependency's own declarations, is left out: nothing here can fix it.
 */
export const check = Effect.fn("Declarations.check")(function* (options: {
  readonly compiler: TsCompiler.CompilerCommand;
}) {
  const { compiler } = options;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const toolchain = yield* Toolchain.Toolchain;
  const repo = yield* Packages.current;
  const exists = (file: string) =>
    fs.exists(file).pipe(fileSystemFailed({ operation: "stat", path: file }));

  const libraries = yield* Effect.forEach(
    Packages.managed(repo).among.filter(
      (member) => !Packages.isPrivate(member) && Packages.kindOf(member) === "library",
    ),
    Effect.fnUntraced(function* (member) {
      const dist = path.join(member.dir, "dist");
      const found = (yield* exists(dist))
        ? yield* SourceFiles.filesIn({
            dir: dist,
            prune: new Set(["node_modules"]),
            extensions: [".d.ts"],
          })
        : [];
      return { member, files: found.map((file) => path.join(dist, file)) };
    }),
    { concurrency: 4 },
  );
  const built = libraries.filter(({ files }) => files.length > 0);
  const checked = {
    packages: built.map(({ member, files }) => ({
      packageName: member.manifest.name ?? path.relative(repo.root, member.dir),
      packagePath: member.dir,
      declarations: files.length,
    })),
    unbuilt: libraries
      .filter(({ files }) => files.length === 0)
      .map(({ member }) => Packages.manifestPath({ path, member })),
  };
  const files = built.flatMap((one) => one.files);
  if (files.length === 0) return { ...checked, failures: [] } satisfies Checked;

  // A Library may use Node's types without saying so, as its consumers have them.
  const typeRoot = path.join(repo.root, "node_modules", "@types");
  const types = (yield* exists(path.join(typeRoot, "node"))) ? ["node"] : [];
  const failures = yield* Effect.scoped(
    Effect.gen(function* () {
      // Outside the Repo, so no other tool reads it while the check runs.
      const tmp = yield* fs
        .makeTempDirectoryScoped({ prefix: "rk-dts-" })
        .pipe(fileSystemFailed({ operation: "write", path: "the system's temp folder" }));
      const project = path.join(tmp, "tsconfig.json");
      const tsconfig = {
        compilerOptions: { ...CONSUMER_OPTIONS, typeRoots: [typeRoot], types },
        files,
      };
      yield* fs
        .writeFileString(project, JSON.stringify(tsconfig))
        .pipe(fileSystemFailed({ operation: "write", path: project }));
      const { output, exitCode } = yield* toolchain.exec([
        ...compiler,
        "-p",
        project,
        "--pretty",
        "false",
      ]);
      const errors = DocExamples.failuresIn({
        output,
        resolve: (file) => path.resolve(repo.root, file),
        written: new Map(),
        config: project,
      });
      // One that reported nothing we can read, or an error in the config we wrote, checked nothing.
      const unread = errors.length === 0 || errors.some((error) => error.path === project);
      if (exitCode !== 0 && unread) {
        return yield* RepoError.CompilerFailed.make({ compiler: compiler.join(" "), exitCode });
      }
      return errors;
    }),
  );
  const ours = new Set(files);
  return { ...checked, failures: failures.filter((one) => ours.has(one.path)) } satisfies Checked;
});
