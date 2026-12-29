/**
 * The package manager a Repo uses: what it lists, installing, and running a
 * tool.
 *
 * Supporting another is a module that exports one `Definition`, as `Pnpm`
 * does, which a CLI lists in `Toolchain.layer`.
 *
 * @since 1.0.0
 */
import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import type * as Layer from "effect/Layer";
import type * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";
import type * as Stdio from "effect/Stdio";
import * as CliError from "effect/cli/CliError";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type * as CliKit from "../CliKit.ts";
import type * as CliKitError from "../CliKitError.ts";
import type * as Draft from "../Draft.ts";
import type * as PackageJson from "./PackageJson.ts";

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
 * **Details**
 *
 * An override that names a catalog, or a dependency of the root's, is given as
 * the specifier that has. One that names what isn't there, which the package
 * manager refuses to install, is left out.
 *
 * **Gotchas**
 *
 * With pnpm, a catalog is read for the package overridden. So when `vite` is
 * overridden with `$core`, and the root has `core` from a catalog, it comes to
 * that catalog's `vite`, and not its `core`.
 *
 * @category models
 * @since 1.0.0
 */
export interface Overrides {
  /** The file they are in, absolute, whether or not it is there. */
  readonly file: string;
  /** The specifier each comes to, by what it applies to, as written: `vite`, or `vite@*`. */
  readonly entries: Readonly<Record<string, string>>;
}

/**
 * How a tool run to its end went.
 *
 * @category models
 * @since 1.0.0
 */
export interface Ran {
  /** Everything it printed on stdout. */
  readonly output: string;
  /** 0 when it succeeded. */
  readonly exitCode: number;
}

/**
 * The shape of the `PackageManager` service.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /** Its name, such as `pnpm`. */
  readonly name: string;
  /** The Workspace patterns the Repo lists its packages with, in order. */
  readonly patterns: Effect.Effect<
    ReadonlyArray<string>,
    InvalidWorkspace | PlatformError.PlatformError,
    Draft.Draft
  >;
  /** The Repo's catalogs; no entries when it has none. */
  readonly catalogs: Effect.Effect<
    Catalogs,
    InvalidWorkspace | PlatformError.PlatformError,
    Draft.Draft
  >;
  /** The Repo's overrides; no entries when it has none. */
  readonly overrides: Effect.Effect<
    Overrides,
    InvalidWorkspace | PackageJson.InvalidPackageJson | PlatformError.PlatformError,
    Draft.Draft
  >;
  /**
   * The folder of every package in the Repo, the root's included, absolute and
   * with symlinks resolved, as `Repo` resolves the root.
   */
  readonly packages: Effect.Effect<
    ReadonlyArray<string>,
    CliKitError.ProcessFailed | UnexpectedOutput
  >;
  /**
   * Installs the Repo, showing its output on stderr as it runs. It brings a
   * lockfile that is out of date up to date, in CI too.
   */
  readonly install: Effect.Effect<void, CliKitError.ProcessFailed>;
  /**
   * Whether a tool is installed at the Repo's root, and not only on the `PATH`,
   * by the name `exec` runs it by, such as `tsc`.
   */
  readonly isInstalled: (tool: string) => Effect.Effect<boolean, PlatformError.PlatformError>;
  /**
   * Runs a tool the Repo has installed, such as `["tsc", "--noEmit"]`, and gives
   * back its output whatever its exit code. A tool a signal stops has none, so
   * it fails with `ProcessKilled`.
   */
  readonly exec: (
    tool: readonly [string, ...Array<string>],
  ) => Effect.Effect<Ran, CliKitError.ProcessNotStarted | CliKitError.ProcessKilled>;
}

/**
 * The package manager the Repo uses.
 *
 * **Example** (Installing the Repo)
 *
 * ```ts
 * import * as PackageManager from "@camocado/clikit/repo/PackageManager"
 *
 * const install = PackageManager.PackageManager.use(({ install }) => install)
 * ```
 *
 * @category services
 * @since 1.0.0
 */
export class PackageManager extends Context.Service<PackageManager, Service>()(
  "@camocado/clikit/repo/PackageManager",
) {}

/**
 * A package manager a CLI supports.
 *
 * @category models
 * @since 1.0.0
 */
export interface Definition {
  /** Its name, as a root `package.json` gives it in `packageManager`. */
  readonly name: string;
  /** The files that mark a Repo's root as using it, such as its lockfile. */
  readonly files: ReadonlyArray<string>;
  /** It, in the Repo at CliKit's `Root`. */
  readonly layer: Layer.Layer<
    PackageManager,
    never,
    | ChildProcessSpawner.ChildProcessSpawner
    | CliKit.Root
    | FileSystem.FileSystem
    | Path.Path
    | Stdio.Stdio
  >;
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
