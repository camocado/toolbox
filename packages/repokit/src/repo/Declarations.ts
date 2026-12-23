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
import * as CompilerRun from "./internal/compilerRun.ts";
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
  /** Every error in the declarations, as the compiler reports it; none when it was `stopped`. */
  readonly failures: ReadonlyArray<RepoError.CompilerError>;
  /** The errors that stopped the compiler before it checked anything, wherever they are. */
  readonly stopped: ReadonlyArray<RepoError.CompilerError>;
}

/** The compiler options of a consumer that checks the packages it installs. */
const CONSUMER_OPTIONS = {
  target: "es2025",
  module: "nodenext",
  strict: true,
  noEmit: true,
  skipLibCheck: false,
};

/**
 * A file with a type error, in every run. The compiler checks no types while
 * any file, a dependency's included, has a syntax error, so a run that doesn't
 * report this one found nothing because it looked at nothing.
 */
const CANARY = { name: "canary.ts", text: "export const checked: string = 0;\n" };

/** What the compiler says of a name that isn't there, by error code. */
const MISSING_NAME: Readonly<Record<string, RegExp>> = {
  // Cannot find name 'W'.
  TS2304: /name '([^']+)'/,
  TS2552: /name '([^']+)'/,
  // Module or namespace … has no exported member 'W'.
  TS2305: /exported member '([^']+)'/,
  TS2614: /exported member '([^']+)'/,
  TS2694: /exported member '([^']+)'/,
  TS2724: /exported member named '([^']+)'/,
  // Property 'w' does not exist on type 'typeof import("…")'.
  TS2339: /^Property '([^']+)' .* type 'typeof import\(/,
  TS2551: /^Property '([^']+)' .* type 'typeof import\(/,
};

/**
 * What a failure says is missing, as a message names it. The build
 * type-checked against the sources, so it is there, and the likely reason it
 * isn't in the declarations is that it is marked `@internal`. `undefined` for
 * any other error.
 */
export const leftOut = ({ code, message }: RepoError.CompilerError): string | undefined =>
  // Module … has no default export.
  code === "TS1192" ? "the default export" : MISSING_NAME[code]?.exec(message)?.[1];

/**
 * Type-checks the `.d.ts` files in the `dist/` of every public Library with
 * `compiler`, all in one run. An error in a file that isn't one of them, such
 * as a dependency's own declarations, is left out, since nothing here can fix
 * it, unless it stopped the compiler from checking the rest.
 */
export const check = Effect.fn("Declarations.check")(function* (options: {
  readonly compiler: TsCompiler.CompilerCommand;
}) {
  const { compiler } = options;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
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
            extensions: [".d.ts", ".d.mts", ".d.cts"],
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
  if (files.length === 0) return { ...checked, failures: [], stopped: [] } satisfies Checked;

  // A Library may use Node's types without saying so, as its consumers have them. A package can
  // have them itself, where the root doesn't.
  const typeRoots = yield* Effect.filter(
    [repo.root, ...built.map(({ member }) => member.dir)].map((dir) =>
      path.join(dir, "node_modules", "@types"),
    ),
    (typeRoot) => exists(path.join(typeRoot, "node")),
  );
  const types = typeRoots.length > 0 ? ["node"] : [];
  return yield* Effect.scoped(
    Effect.gen(function* () {
      const inTemp = fileSystemFailed({ operation: "write", path: "the system's temp folder" });
      // Outside the Repo, so no other tool reads it while the check runs. Resolved, as the
      // compiler reports it: on macOS the temp folder is behind a symlink.
      const tmp = yield* fs
        .makeTempDirectoryScoped({ prefix: "rk-dts-" })
        .pipe(Effect.flatMap(fs.realPath), inTemp);
      const project = path.join(tmp, "tsconfig.json");
      const canary = path.join(tmp, CANARY.name);
      const tsconfig = {
        compilerOptions: { ...CONSUMER_OPTIONS, typeRoots, types },
        files: [...files, canary],
      };
      yield* fs.writeFileString(canary, CANARY.text).pipe(inTemp);
      yield* fs.writeFileString(project, JSON.stringify(tsconfig)).pipe(inTemp);
      const { errors, exitCode } = yield* CompilerRun.run({ root: repo.root, compiler, project });
      if (errors.some((error) => error.path === canary)) {
        const ours = new Set(files);
        const failures = errors.filter((error) => ours.has(error.path));
        return { ...checked, failures, stopped: [] } satisfies Checked;
      }
      // Nothing we can read, or an error in the config we wrote, is a failure of the tool.
      if (errors.length === 0 || errors.some((error) => error.path === project)) {
        return yield* RepoError.CompilerFailed.make({
          compiler: compiler.join(" "),
          exitCode,
          check: "dts check",
        });
      }
      return { ...checked, failures: [], stopped: errors } satisfies Checked;
    }),
  );
});
