/**
 * What a package manager is to a Repo CLI: one shape for each, and finding
 * which one a Repo uses.
 *
 * Supporting another is a module that exports one `PackageManager`, as `Pnpm`
 * does, which a CLI lists in `Toolchain.layer`.
 *
 * @since 1.0.0
 */
import { Effect, FileSystem, Option, Path, type PlatformError, Schema, type Stdio } from "effect";
import { CliError } from "effect/cli";
import type { ChildProcess, ChildProcessSpawner } from "effect/process";
import type * as CliKitError from "../CliKitError.ts";
import type * as Draft from "../Draft.ts";

const TypeId = "~@camocado/clikit/repo/PackageManager";

/**
 * The catalogs a Repo keeps its dependencies' versions in, and where.
 *
 * @category models
 * @since 1.0.0
 */
export interface Catalogs {
  /** The file they are in, absolute, whether or not it is there. */
  readonly file: string;
  /** What each lists for a package's name, by the catalog's own; the unnamed one is `default`. */
  readonly entries: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

/**
 * The versions a Repo forces on every package in its tree, and where.
 *
 * @category models
 * @since 1.0.0
 */
export interface Overrides {
  /** The file they are in, absolute, whether or not it is there. */
  readonly file: string;
  /** The specifier each forces, by what it applies to, as written: `vite`, or `vite@*`. */
  readonly entries: Readonly<Record<string, string>>;
}

/**
 * A package manager a CLI supports. `root` is the Repo's root, absolute.
 *
 * @category models
 * @since 1.0.0
 */
export interface PackageManager {
  /** Its name, as a root `package.json` gives it in `packageManager`. */
  readonly name: string;
  /** The files that mark a Repo's root as using it, such as its lockfile. */
  readonly files: ReadonlyArray<string>;
  /** The Workspace patterns the Repo lists its packages with, in order. */
  readonly patterns: (
    root: string,
  ) => Effect.Effect<
    ReadonlyArray<string>,
    InvalidWorkspace | PlatformError.PlatformError,
    Draft.Draft | Path.Path
  >;
  /** The Repo's catalogs; no entries when it has none. */
  readonly catalogs: (
    root: string,
  ) => Effect.Effect<
    Catalogs,
    InvalidWorkspace | PlatformError.PlatformError,
    Draft.Draft | Path.Path
  >;
  /** The Repo's overrides; no entries when it has none. */
  readonly overrides: (
    root: string,
  ) => Effect.Effect<
    Overrides,
    InvalidWorkspace | PlatformError.PlatformError,
    Draft.Draft | Path.Path
  >;
  /**
   * The folder of every package in the Repo, the root's included, absolute and
   * with symlinks resolved, as `Repo` resolves the root.
   */
  readonly packages: (
    root: string,
  ) => Effect.Effect<
    ReadonlyArray<string>,
    CliKitError.ProcessFailed | UnexpectedOutput,
    ChildProcessSpawner.ChildProcessSpawner | Stdio.Stdio
  >;
  /** Installs the Repo, showing its output on stderr as it runs. */
  readonly install: (
    root: string,
  ) => Effect.Effect<
    void,
    CliKitError.ProcessFailed,
    ChildProcessSpawner.ChildProcessSpawner | Stdio.Stdio
  >;
  /** The command that runs a tool the Repo has installed, such as `["tsc", "--noEmit"]`. */
  readonly exec: (
    root: string,
    tool: readonly [string, ...Array<string>],
  ) => ChildProcess.StandardCommand;
}

/**
 * A tool printed output that can't be read, such as something other than JSON.
 *
 * @category errors
 * @since 1.0.0
 */
export class UnexpectedOutput extends Schema.TaggedError<UnexpectedOutput>(
  `${TypeId}/UnexpectedOutput`,
)("UnexpectedOutput", {
  /** The command, such as `vp ls`. */
  command: Schema.String,
  /** What it printed. */
  output: Schema.String,
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.command} printed unexpected output: ${this.output}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * The file that lists a Repo's Workspace patterns, and may hold its catalogs
 * and overrides, can't be read as one.
 *
 * @category errors
 * @since 1.0.0
 */
export class InvalidWorkspace extends Schema.TaggedError<InvalidWorkspace>(
  `${TypeId}/InvalidWorkspace`,
)("InvalidWorkspace", {
  /** The file, absolute. */
  path: Schema.String,
  /** What is wrong with it. */
  issue: Schema.String,
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.path} can't be read as a workspace file: ${this.issue}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** Those a CLI may not support, so a Repo on one is told which it uses. */
const WELL_KNOWN: ReadonlyArray<Pick<PackageManager, "name" | "files">> = [
  { name: "pnpm", files: ["pnpm-workspace.yaml", "pnpm-lock.yaml"] },
  { name: "bun", files: ["bun.lock", "bun.lockb"] },
  { name: "yarn", files: ["yarn.lock"] },
  { name: "npm", files: ["package-lock.json"] },
];

const Declared = Schema.Struct({ name: Schema.String });
const Root = Schema.fromJsonString(
  Schema.Struct({
    packageManager: Schema.optionalKey(Schema.Unknown),
    devEngines: Schema.optionalKey(Schema.Unknown),
  }),
);
const DevEngines = Schema.Struct({
  packageManager: Schema.Union([Declared, Schema.NonEmptyArray(Declared)]),
});

/** The package manager a root `package.json` names, whichever way it does. */
const declaredIn = Effect.fnUntraced(
  function* (text: string) {
    const root = yield* Schema.decodeEffect(Root)(text);
    const engines = Schema.decodeUnknownOption(DevEngines)(root.devEngines).pipe(
      Option.map(({ packageManager }) =>
        "name" in packageManager ? packageManager.name : packageManager[0].name,
      ),
    );
    const pinned = Schema.decodeUnknownOption(Schema.String)(root.packageManager).pipe(
      Option.flatMap((value) => Option.fromUndefinedOr(value.split("@")[0])),
    );
    return Option.orElse(engines, () => pinned);
  },
  // Only a hint: whoever reads the manifest reports what is wrong with it.
  Effect.orElseSucceed(() => Option.none<string>()),
);

/**
 * The name of the package manager the Repo at `root` uses, if anything says.
 *
 * **Details**
 *
 * What the root `package.json` names wins, in `devEngines.packageManager` or
 * `packageManager`; otherwise the first of `supported`, then of the well-known
 * ones, with a file of its own there.
 *
 * @category getters
 * @since 1.0.0
 */
export const detect = Effect.fn("PackageManager.detect")(function* (
  root: string,
  supported: ReadonlyArray<Pick<PackageManager, "name" | "files">> = [],
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const manifest = path.join(root, "package.json");
  if (yield* fs.exists(manifest)) {
    const declared = yield* declaredIn(yield* fs.readFileString(manifest));
    if (Option.isSome(declared)) {
      return declared;
    }
  }
  const found = yield* Effect.findFirst([...supported, ...WELL_KNOWN], ({ files }) =>
    Effect.map(
      Effect.forEach(files, (file) => fs.exists(path.join(root, file))),
      (there) => there.includes(true),
    ),
  );
  return Option.map(found, ({ name }) => name);
});
