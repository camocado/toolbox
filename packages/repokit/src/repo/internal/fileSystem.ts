import * as Effect from "effect/Effect";
import type * as PlatformError from "effect/PlatformError";
import * as RepoError from "../RepoError.ts";

/**
 * Names a filesystem failure by what was being done, and to which path.
 *
 * **When to use**
 *
 * Pipe every `FileSystem` call through it, so a failure says what was
 * being done rather than only what the platform reported.
 *
 * @internal
 */
export const fileSystemFailed =
  ({ operation, path }: { readonly operation: string; readonly path: string }) =>
  <A, R>(
    effect: Effect.Effect<A, PlatformError.PlatformError, R>,
  ): Effect.Effect<A, RepoError.FileSystemFailed, R> =>
    Effect.mapError(effect, (cause) => RepoError.FileSystemFailed.make({ operation, path, cause }));
