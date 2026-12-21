/**
 * The tools a Repo uses, found from the Repo itself, and running them.
 *
 * @since 1.0.0
 */
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Schema from "effect/Schema";
import type * as Stdio from "effect/Stdio";
import * as CliError from "effect/cli/CliError";
import type * as ChildProcess from "effect/process/ChildProcess";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as CliKit from "../CliKit.ts";
import type * as CliKitError from "../CliKitError.ts";
import type * as Draft from "../Draft.ts";
import { detectPackageManager } from "../internal/packageManagerDetection.ts";
import * as Subprocess from "../Subprocess.ts";
import type * as Formatter from "./Formatter.ts";
import type * as PackageManager from "./PackageManager.ts";

const TypeId = "~@camocado/clikit/repo/Toolchain";

/**
 * How a tool run to its end went.
 *
 * @category models
 * @since 1.0.0
 */
export interface Ran {
  /** The command that ran, as a failure names it. */
  readonly command: string;
  /** Everything it printed on stdout. */
  readonly output: string;
  /** 0 when it succeeded. */
  readonly exitCode: number;
}

/**
 * The shape of the `Toolchain` service.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /** The package manager the Repo uses. */
  readonly packageManager: string;
  /** The Workspace patterns the Repo lists its packages with, in order. */
  readonly patterns: Effect.Effect<
    ReadonlyArray<string>,
    PackageManager.InvalidWorkspace | PlatformError.PlatformError,
    Draft.Draft
  >;
  /** The Repo's catalogs; no entries when it has none. */
  readonly catalogs: Effect.Effect<
    PackageManager.Catalogs,
    PackageManager.InvalidWorkspace | PlatformError.PlatformError,
    Draft.Draft
  >;
  /** The Repo's overrides; no entries when it has none. */
  readonly overrides: Effect.Effect<
    PackageManager.Overrides,
    PackageManager.InvalidWorkspace | PlatformError.PlatformError,
    Draft.Draft
  >;
  /** The folder of every package in the Repo, absolute, the root's included. */
  readonly packages: Effect.Effect<
    ReadonlyArray<string>,
    CliKitError.ProcessFailed | PackageManager.UnexpectedOutput
  >;
  /** Installs the Repo, showing its output on stderr as it runs. */
  readonly install: Effect.Effect<void, CliKitError.ProcessFailed>;
  /** Runs a tool the Repo has installed, and gives back its output whatever its exit code. */
  readonly exec: (
    tool: readonly [string, ...Array<string>],
  ) => Effect.Effect<Ran, CliKitError.ProcessNotStarted>;
  /** The formatter the Repo uses, of those the CLI supports. */
  readonly formatter: Option.Option<{
    /** Its command, as a person types it. */
    readonly name: string;
    /** Formats files, each absolute, in place. */
    readonly format: (
      files: ReadonlyArray<string>,
    ) => Effect.Effect<void, CliKitError.ProcessFailed>;
  }>;
}

/**
 * The tools a Repo uses.
 *
 * @category services
 * @since 1.0.0
 */
export class Toolchain extends Context.Service<Toolchain, Service>()(
  "@camocado/clikit/repo/Toolchain",
) {}

/**
 * The Repo uses a package manager the CLI doesn't support, or none was found.
 *
 * @category errors
 * @since 1.0.0
 */
export class UnsupportedPackageManager extends Schema.TaggedError<UnsupportedPackageManager>(
  `${TypeId}/UnsupportedPackageManager`,
)("UnsupportedPackageManager", {
  /** The Repo's root. */
  root: Schema.String,
  /** The one found, if any. */
  found: Schema.optionalKey(Schema.String),
  /** Those the CLI supports. */
  supported: Schema.Array(Schema.String),
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    const supported = `supported: ${this.supported.join(", ")}`;
    return this.found === undefined
      ? `Could not tell which package manager ${this.root} uses; ${supported}`
      : `${this.root} uses ${this.found}, which isn't supported yet; ${supported}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * The tools a CLI supports.
 *
 * @category models
 * @since 1.0.0
 */
export interface Options {
  /** The package managers it supports. */
  readonly packageManagers: ReadonlyArray<PackageManager.PackageManager>;
  /** The formatters it supports; the first the Repo uses is the one. */
  readonly formatters?: ReadonlyArray<Formatter.Formatter>;
}

const labelOf = (command: ChildProcess.StandardCommand) =>
  [command.command, ...command.args].join(" ");

const make = Effect.fnUntraced(function* (options: Options) {
  const root = yield* CliKit.Root;
  const context = yield* Effect.context<
    ChildProcessSpawner.ChildProcessSpawner | Stdio.Stdio | FileSystem.FileSystem | Path.Path
  >();
  const path = yield* Path.Path;
  const found = yield* detectPackageManager(root, options.packageManagers);
  const packageManager = options.packageManagers.find(({ name }) => Option.contains(found, name));
  if (packageManager === undefined) {
    return yield* UnsupportedPackageManager.make({
      root,
      ...(Option.isNone(found) ? {} : { found: found.value }),
      supported: options.packageManagers.map(({ name }) => name),
    });
  }
  const formatter = yield* Effect.findFirst(options.formatters ?? [], (one) => one.detect(root));

  return Toolchain.of({
    packageManager: packageManager.name,
    patterns: Effect.provideService(packageManager.patterns(root), Path.Path, path),
    catalogs: Effect.provideService(packageManager.catalogs(root), Path.Path, path),
    overrides: Effect.provideService(packageManager.overrides(root), Path.Path, path),
    packages: Effect.provideContext(packageManager.packages(root), context),
    install: Effect.provideContext(packageManager.install(root), context),
    exec: Effect.fn("Toolchain.exec")(function* (tool) {
      const command = packageManager.exec(root, tool);
      const label = labelOf(command);
      const { output, exitCode } = yield* Subprocess.outputAndExitCode({ command, label });
      return { command: label, output, exitCode } satisfies Ran;
    }, Effect.provideContext(context)),
    formatter: Option.map(formatter, ({ name, format }) => ({
      name,
      format: (files) => Effect.provideContext(format(root, files), context),
    })),
  });
});

/**
 * The tools the Repo at CliKit's `Root` uses, of those in `options`.
 *
 * **Details**
 *
 * Fails with `UnsupportedPackageManager`, naming the one found, when the Repo
 * uses one that isn't in `options`.
 *
 * **Example** (A CLI for Repos on pnpm and Vite+)
 *
 * ```ts
 * import * as Toolchain from "@camocado/clikit/repo/Toolchain"
 * import * as VitePlus from "@camocado/clikit/repo/VitePlus"
 *
 * const tools = Toolchain.layer({
 *   packageManagers: [VitePlus.pnpm],
 *   formatters: [VitePlus.formatter]
 * })
 * ```
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = (options: Options) => Layer.effect(Toolchain, make(options));
