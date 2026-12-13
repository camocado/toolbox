/**
 * What a formatter is to a Repo CLI: one shape for each.
 *
 * @since 1.0.0
 */
import type { Effect, FileSystem, Path, PlatformError, Stdio } from "effect";
import type { ChildProcessSpawner } from "effect/process";
import type * as CliKitError from "@camocado/clikit/CliKitError";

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
