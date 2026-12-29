/**
 * The Draft: the changes a command has made to files but not yet written.
 *
 * A command reads, writes and removes through it. Reads see the run's
 * earlier changes, falling through to the files as they are otherwise; the
 * changes themselves are held until `commit`, which applies them in order and
 * then runs the after-commit actions, or under a dry run applies nothing and
 * reports what it would have done. Either way it returns the same Result,
 * `Committed`, which `outputText` and `outputAdvice` print.
 *
 * This module is the contract, its printing, and `layerFileSystem`, the layer
 * over Effect's `FileSystem`: CliKit imports no platform package, and a CLI
 * provides its platform's `FileSystem` (ADR-0005). `TestDraft`, in
 * `@camocado/clikit/testing`, is that layer over files in memory, for tests. A
 * Draft made any other way isn't one a check can follow its fixes through. The
 * service has no default, so a program that requires it without providing a
 * layer doesn't compile.
 *
 * @since 1.0.0
 */
import type * as Cause from "effect/Cause";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Function from "effect/Function";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import type * as Schema from "effect/Schema";
import type * as CliError from "effect/cli/CliError";
import * as Change from "./Change.ts";
import * as CliKit from "./CliKit.ts";
import type * as CliKitError from "./CliKitError.ts";
import type { DryRun } from "./DryRun.ts";
import { madeLine } from "./internal/changeText.ts";
import { Committed as CommittedSchema } from "./internal/committed.ts";
import * as HeldChanges from "./internal/heldChanges.ts";
import * as Style from "./Style.ts";

/**
 * What committing a Draft did, or under a dry run what it would have done:
 * one shape for both, so a program reading `--json` parses one.
 *
 * @category schemas
 * @since 1.0.0
 */
export const Committed: Schema.Struct<{
  /** Whether this was a dry run, which wrote nothing and ran nothing. */
  readonly dryRun: Schema.Boolean;
  /** The changes, in the order they apply. */
  readonly changes: Schema.$Array<typeof Change.Change>;
  /** The after-commit actions that ran, or under a dry run would run, in order. */
  readonly runs: Schema.$Array<Schema.String>;
  /** The after-commit actions left for the user to run, in order. */
  readonly userRuns: Schema.$Array<Schema.String>;
}> = CommittedSchema;
/**
 * What committing a Draft did, or under a dry run what it would have done.
 *
 * @category models
 * @since 1.0.0
 */
export interface Committed extends Schema.Schema.Type<typeof Committed> {}

/**
 * What an after-commit action may fail with: an error that has a `userMessage`,
 * which Effect prints as one meant for people.
 *
 * **Details**
 *
 * Effect's `PlatformError` has none, so an action that reads or writes files
 * maps it to an error of the CLI's own. An error with no `userMessage` is
 * printed as a stack trace.
 *
 * @category models
 * @since 1.0.0
 */
export interface AfterCommitError extends Cause.YieldableError {
  /** What a person reads. */
  readonly [CliError.userMessage]: string;
}

/**
 * What a Draft offers a command. Every path is absolute. A change reads the
 * files to decide what it holds, so it fails as a read does.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /** A file's text as this run has left it. */
  readonly readFileString: (path: string) => Effect.Effect<string, PlatformError.PlatformError>;
  /**
   * Whether a file or directory is there, as this run has left it. None is at a
   * path nothing can be at, such as one through a file, so a path read from a
   * file can be asked about as it is.
   */
  readonly exists: (path: string) => Effect.Effect<boolean, PlatformError.PlatformError>;
  /** The names in a directory as this run has left it, sorted. */
  readonly readDirectory: (
    path: string,
  ) => Effect.Effect<ReadonlyArray<string>, PlatformError.PlatformError>;
  /**
   * Holds a write of `contents` to `path`, unless the file already holds them.
   * A second write to a file nothing has touched since replaces the first, and
   * one that puts the file back as it was leaves no change to it. A new file
   * that starts with `#!`, a script, is made executable on a disk.
   */
  readonly writeFileString: (
    path: string,
    contents: string,
  ) => Effect.Effect<void, PlatformError.PlatformError>;
  /**
   * Holds the removal of a file or directory, if it is there. A symlink is
   * removed itself, one that leads nowhere included, never what it leads to.
   */
  readonly remove: (path: string) => Effect.Effect<void, PlatformError.PlatformError>;
  /**
   * The changes held now, in the order they apply, as `commit` would report
   * them: a file written twice is one change, one put back as it was is none,
   * and one written and then removed is both. The same under a dry run, and
   * none after a commit, which empties the Draft.
   */
  readonly changes: Effect.Effect<ReadonlyArray<Change.Change>>;
  /**
   * Queues an after-commit action: `commit` runs it once the changes are
   * applied, after those queued before it, and a dry run lists it by `label`.
   * Its requirements are taken from where it is queued, and it may fail only
   * with an error that has a `userMessage`. With `leaveToUser`,
   * such as for an install `--no-install` turned off, it doesn't run: the
   * Result names it, and `outputAdvice` tells the user to run it.
   */
  readonly afterCommitAction: <E extends AfterCommitError, R>(
    label: string,
    action: Effect.Effect<void, E, R>,
    options?: {
      /** Leave the action for the user to run, and don't run it. */
      readonly leaveToUser?: boolean;
    },
  ) => Effect.Effect<void, never, R>;
  /**
   * Applies the held changes in order, then runs the after-commit actions in
   * order. Under a dry run, applies and runs nothing. Either way it reports
   * them and empties the Draft. A command that needs no action when nothing
   * changed queues none. When a change fails, the directories this commit
   * made are removed, with all they hold. When an action fails, the changes
   * stay, the actions after it don't run, and `AfterCommitFailed` says both.
   */
  readonly commit: Effect.Effect<
    Committed,
    PlatformError.PlatformError | CliKitError.AfterCommitFailed,
    DryRun
  >;
}

/**
 * The run's Draft.
 *
 * **Example** (Writing a file a command read)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as Draft from "@camocado/clikit/Draft"
 *
 * const bump = Effect.gen(function* () {
 *   const draft = yield* Draft.Draft
 *   const version = yield* draft.readFileString("/repo/VERSION")
 *   yield* draft.writeFileString("/repo/VERSION", `${Number(version) + 1}`)
 *   return yield* draft.commit
 * })
 * ```
 *
 * **Example** (Formatting what a command wrote)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as Change from "@camocado/clikit/Change"
 * import type * as CliKitError from "@camocado/clikit/CliKitError"
 * import * as Draft from "@camocado/clikit/Draft"
 *
 * declare const format: (
 *   files: ReadonlyArray<string>
 * ) => Effect.Effect<void, CliKitError.ProcessFailed>
 *
 * const formatWritten = Effect.gen(function* () {
 *   const draft = yield* Draft.Draft
 *   const written = (yield* draft.changes).flatMap((change) =>
 *     Change.Change.match(change, {
 *       Create: ({ path }) => [path],
 *       Update: ({ path }) => [path],
 *       Remove: () => []
 *     })
 *   )
 *   if (written.length > 0) {
 *     yield* draft.afterCommitAction("vp fmt", format(written))
 *   }
 * })
 * ```
 *
 * @category services
 * @since 1.0.0
 */
export class Draft extends Context.Service<Draft, Service>()("@camocado/clikit/Draft") {}

/**
 * The Draft over Effect's `FileSystem`: on the disk, given a platform's, such
 * as `NodeServices.layer`.
 *
 * **Details**
 *
 * Writes and removes reach the files only when the command commits. A write
 * makes the directories it needs.
 *
 * **Example** (A CLI's Draft)
 *
 * ```ts
 * import * as NodeServices from "@effect/platform-node/NodeServices"
 * import * as Layer from "effect/Layer"
 * import * as Draft from "@camocado/clikit/Draft"
 *
 * const draft = Draft.layerFileSystem.pipe(Layer.provide(NodeServices.layer))
 * ```
 *
 * @category layers
 * @since 1.0.0
 */
export const layerFileSystem: Layer.Layer<Draft, never, FileSystem.FileSystem | Path.Path> =
  Layer.effect(Draft, HeldChanges.make);

const LABEL_WIDTH = "remove".length;

const show = Effect.gen(function* () {
  const style = yield* Style.Style;
  const root = yield* CliKit.Root;
  const path = yield* Path.Path;
  return {
    style,
    path: (absolute: string) => style.code(path.relative(root, absolute)),
    tag: (word: string, paint: (text: string) => string) => `[${paint(word)}]`,
    label: (word: string, paint: (text: string) => string) =>
      `${paint(word)}${" ".repeat(LABEL_WIDTH - word.length)}`,
  };
});

/**
 * A Draft's Result as text, paths relative to `CliKit.Root`. A dry run lists
 * what it would change and the actions it would run; a real run has a
 * `[created]`, `[updated]` or `[removed]` line per change. Either has no lines
 * when there is nothing to list.
 *
 * **Example** (Printing a commit)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as Draft from "@camocado/clikit/Draft"
 * import * as Output from "@camocado/clikit/Output"
 *
 * const handler = Effect.flatMap(Draft.Draft, (draft) => draft.commit).pipe(
 *   Output.command({
 *     result: Draft.Committed,
 *     text: Draft.outputText,
 *     advice: Draft.outputAdvice
 *   })
 * )
 * ```
 *
 * @category formatting
 * @since 1.0.0
 */
export const outputText = (result: Committed) =>
  Effect.map(
    Effect.all([show, madeLine], { concurrency: 1 }),
    ([s, made]): ReadonlyArray<string> => {
      if (result.changes.length === 0 && result.runs.length === 0) {
        return [];
      }
      return result.dryRun
        ? [
            `${s.tag("dry run", s.style.caution)} nothing written. Would:`,
            ...result.changes.map(
              Change.Change.match({
                Create: ({ path }) => `  ${s.label("create", s.style.addition)} ${s.path(path)}`,
                Update: ({ path }) => `  ${s.label("update", s.style.alteration)} ${s.path(path)}`,
                Remove: ({ path }) => `  ${s.label("remove", s.style.danger)} ${s.path(path)}`,
              }),
            ),
            ...result.runs.map(
              (label) => `  ${s.label("run", Function.identity)} ${s.style.code(label)}`,
            ),
          ]
        : result.changes.map(made);
    },
  );

/**
 * The advice after a Draft's Result: the after-commit actions left for the
 * user, in order, as one instruction, the same under a dry run.
 *
 * @category formatting
 * @since 1.0.0
 */
export const outputAdvice = (result: Pick<Committed, "userRuns">) =>
  Effect.map(show, (s): ReadonlyArray<string> =>
    result.userRuns.length === 0
      ? []
      : [
          `${s.tag("next", s.style.info)} run ${result.userRuns
            .map((label) => s.style.code(label))
            .join(", then ")}`,
        ],
  );
