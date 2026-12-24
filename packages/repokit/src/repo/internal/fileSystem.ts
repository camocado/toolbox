import * as Effect from "effect/Effect";
import type * as PlatformError from "effect/PlatformError";
import * as RepoError from "../RepoError.ts";

/**
 * Names a filesystem failure in the caller's own words.
 *
 * **When to use**
 *
 * Only where they say more than the error does, such as "the system's temp
 * folder" for a random path in it. `RepoError.fromPlatformError` reads what was
 * being done, and to which path, from the error itself.
 *
 * @internal
 */
export const fileSystemFailed =
  ({ operation, path }: { readonly operation: string; readonly path: string }) =>
  <A, R>(
    effect: Effect.Effect<A, PlatformError.PlatformError, R>,
  ): Effect.Effect<A, RepoError.FileSystemFailed, R> =>
    Effect.mapError(effect, (cause) => RepoError.FileSystemFailed.make({ operation, path, cause }));
