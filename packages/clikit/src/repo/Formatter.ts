/**
 * What a formatter is to a Repo CLI: one shape for each.
 *
 * @since 1.0.0
 */
import type * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import type * as Stdio from "effect/Stdio";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type * as CliKitError from "../CliKitError.ts";

/**
 * A formatter a CLI supports. `root` is the Repo's root, absolute.
 *
 * @category models
 * @since 1.0.0
 */
export interface Formatter {
  /** Its command, as a person types it, such as `vp fmt`. */
  readonly name: string;
  /** Whether the Repo uses it. */
  readonly detect: (
    root: string,
  ) => Effect.Effect<boolean, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path>;
  /** Formats `files`, each absolute, in place. */
  readonly format: (
    root: string,
    files: ReadonlyArray<string>,
  ) => Effect.Effect<
    void,
    CliKitError.ProcessFailed,
    ChildProcessSpawner.ChildProcessSpawner | Stdio.Stdio
  >;
}
