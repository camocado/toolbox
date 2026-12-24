/**
 * The formatter a Repo uses, of those the CLI supports.
 *
 * Supporting another is a module that exports one `Definition`, as `VitePlus`
 * does, which a CLI lists in `Toolchain.layer`.
 *
 * @since 1.0.0
 */
import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import type * as Layer from "effect/Layer";
import type * as Option from "effect/Option";
import type * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import type * as Stdio from "effect/Stdio";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type * as CliKit from "../CliKit.ts";
import type * as CliKitError from "../CliKitError.ts";

/**
 * The shape of the `Formatter` service.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /** Its command, as a person types it, such as `vp fmt`; none when the Repo uses none the CLI supports. */
  readonly name: Option.Option<string>;
  /** Formats `files`, each absolute, in place. Without a formatter, it does nothing. */
  readonly format: (files: ReadonlyArray<string>) => Effect.Effect<void, CliKitError.ProcessFailed>;
}

/**
 * The formatter the Repo uses, there even when it uses none the CLI supports,
 * so a command formats what it wrote either way.
 *
 * **Example** (Formatting a file)
 *
 * ```ts
 * import * as Formatter from "@camocado/clikit/repo/Formatter"
 *
 * const format = Formatter.Formatter.use(({ format }) => format(["/repo/package.json"]))
 * ```
 *
 * @category services
 * @since 1.0.0
 */
export class Formatter extends Context.Service<Formatter, Service>()(
  "@camocado/clikit/repo/Formatter",
) {}

/**
 * A formatter a CLI supports.
 *
 * @category models
 * @since 1.0.0
 */
export interface Definition {
  /** Whether the Repo at CliKit's `Root` uses it. */
  readonly detect: Effect.Effect<
    boolean,
    PlatformError.PlatformError,
    CliKit.Root | FileSystem.FileSystem | Path.Path
  >;
  /** It, in the Repo at CliKit's `Root`. */
  readonly layer: Layer.Layer<
    Formatter,
    never,
    | ChildProcessSpawner.ChildProcessSpawner
    | CliKit.Root
    | FileSystem.FileSystem
    | Path.Path
    | Stdio.Stdio
  >;
}
