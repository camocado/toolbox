/**
 * How a check follows what its rules change in the Draft. `HeldChanges`
 * consults `Watch` as it holds and commits changes, so a rule is followed
 * whichever Draft it reads from context, or read before it was followed.
 * `Findings.fix` watches one fix, and `Check.failOnFindings` the whole check.
 */
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import type * as PlatformError from "effect/PlatformError";

/**
 * How the files read at one point in the run.
 *
 * @internal
 */
export interface Reads {
  readonly exists: (path: string) => Effect.Effect<boolean, PlatformError.PlatformError>;
  readonly readFileString: (path: string) => Effect.Effect<string, PlatformError.PlatformError>;
  readonly readDirectory: (
    path: string,
  ) => Effect.Effect<ReadonlyArray<string>, PlatformError.PlatformError>;
}

/** @internal */
export interface Service {
  /** Runs before a change to `path` is held. `now` reads the files as the run has left them then. */
  readonly beforeChange: (
    path: string,
    now: Effect.Effect<Reads>,
  ) => Effect.Effect<void, PlatformError.PlatformError>;
  /** Runs before a commit, under a dry run too, with the files before the run's changes and after. */
  readonly beforeCommit: (reads: {
    readonly before: Reads;
    readonly after: Reads;
  }) => Effect.Effect<void, PlatformError.PlatformError>;
}

/**
 * Outside a check nothing follows the Draft, so it does nothing.
 *
 * @internal
 */
export const Watch = Context.Reference<Service>("@camocado/clikit/Draft/Watch", {
  defaultValue: () => ({ beforeChange: () => Effect.void, beforeCommit: () => Effect.void }),
});

/**
 * What is at a path.
 *
 * @internal
 */
export type Entry = Data.TaggedEnum<{
  Nothing: {};
  File: { readonly text: string };
  Directory: {};
}>;
/** @internal */
export const Entry = Data.taggedEnum<Entry>();

/** @internal */
export const entryAt = Effect.fnUntraced(function* (reads: Reads, path: string) {
  if (!(yield* reads.exists(path))) {
    return Entry.Nothing();
  }
  return yield* reads.readFileString(path).pipe(
    Effect.map((text) => Entry.File({ text })),
    // Not a file, unless it doesn't read as a directory either: then why it didn't read stands.
    Effect.catch((error) =>
      reads.readDirectory(path).pipe(
        Effect.as(Entry.Directory()),
        Effect.mapError(() => error),
      ),
    ),
  );
});

/**
 * Whether a change left what was at a path as it was. A directory is taken as
 * changed: nothing compares what is in it.
 *
 * @internal
 */
export const isUnchanged = ({ before, after }: { readonly before: Entry; readonly after: Entry }) =>
  (before._tag === "Nothing" && after._tag === "Nothing") ||
  (before._tag === "File" && after._tag === "File" && before.text === after.text);
