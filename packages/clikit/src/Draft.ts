/**
 * The Draft: the changes a command has made to files but not yet written.
 *
 * A command reads, writes, copies and removes through it. Reads see the run's
 * earlier changes, falling through to the files as they are otherwise; the
 * changes themselves are held until `commit`, which applies them in order and
 * then runs the after-commit actions, or under a dry run applies nothing and
 * reports what it would have done. Either way it returns the same Result,
 * `Committed`, which `outputText` and `outputAdvice` print.
 *
 * This module is the contract, its printing, and `layerFileSystem`, the layer
 * over Effect's `FileSystem`: CliKit imports no platform package, and a CLI
 * provides its platform's `FileSystem` (ADR-0006). `HeldChanges` builds a Draft
 * from how a layer reads and changes its files, and `TestDraft`, in
 * `@camocado/clikit/testing`, is the in-memory layer for tests. The service has
 * no default, so a program that requires it without providing a layer doesn't
 * compile.
 *
 * @since 1.0.0
 */
import {
  type Cause,
  Context,
  Effect,
  FileSystem,
  Function,
  Layer,
  Path,
  type PlatformError,
  Schema,
} from "effect";
import * as Change from "./Change.ts";
import * as CliKit from "./CliKit.ts";
import type { DryRun } from "./DryRun.ts";
import * as HeldChanges from "./HeldChanges.ts";
import { madeLine } from "./internal/change-text.ts";
import { Committed as CommittedSchema } from "./internal/committed.ts";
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
 * What a Draft offers a command. Every path is absolute. A change reads the
 * files to decide what it holds, so it fails as a read does.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /** A file's text as this run has left it. */
  readonly readFileString: (path: string) => Effect.Effect<string, PlatformError.PlatformError>;
  /** Whether a file or directory is there, as this run has left it. */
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
   * Holds a copy of a file or directory, which must be there. Copied onto a
   * directory, it merges into it, its files replacing those of the same name.
   */
  readonly copy: (from: string, to: string) => Effect.Effect<void, PlatformError.PlatformError>;
  /**
   * Holds the removal of a file or directory, if it is there. A symlink is
   * removed itself, one that leads nowhere included, never what it leads to.
   */
  readonly remove: (path: string) => Effect.Effect<void, PlatformError.PlatformError>;
  /**
   * Queues an after-commit action: `commit` runs it once the changes are
   * applied, after those queued before it, and a dry run lists it by `label`.
   * Its requirements are taken from where it is queued. With `leaveToUser`,
   * such as for an install `--no-install` turned off, it doesn't run: the
   * Result names it, and `outputAdvice` tells the user to run it.
   */
  readonly afterCommitAction: <E extends Cause.YieldableError, R>(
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
   * made are removed, with all they hold.
   */
  readonly commit: Effect.Effect<
    Committed,
    PlatformError.PlatformError | Cause.YieldableError,
    DryRun
  >;
}

/**
 * The run's Draft.
 *
 * **Example** (Writing a file a command read)
 *
 * ```ts
 * import { Effect } from "effect"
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
 * Writes, copies and removes reach the files only when the command commits. A
 * write or copy makes the directories it needs.
 *
 * **Example** (A CLI's Draft)
 *
 * ```ts
 * import { NodeServices } from "@effect/platform-node"
 * import { Layer } from "effect"
 * import * as Draft from "@camocado/clikit/Draft"
 *
 * const draft = Draft.layerFileSystem.pipe(Layer.provide(NodeServices.layer))
 * ```
 *
 * @category layers
 * @since 1.0.0
 */
export const layerFileSystem: Layer.Layer<Draft, never, FileSystem.FileSystem | Path.Path> =
  Layer.effect(
    Draft,
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const makeParent = (file: string) =>
        fs.makeDirectory(path.dirname(file), { recursive: true });

      return yield* HeldChanges.make({
        readFileString: (file) => fs.readFileString(file),
        exists: (file) => fs.exists(file),
        readDirectory: (dir) => fs.readDirectory(dir),
        apply: HeldChanges.HeldChange.$match({
          // A script can be run by its path as soon as it is written. One already there keeps its mode.
          Write: ({ path: file, contents }) =>
            Effect.andThen(
              makeParent(file),
              fs.writeFileString(file, contents, {
                mode: contents.startsWith("#!") ? 0o755 : 0o644,
              }),
            ),
          // Effect's copy skips files already at the target unless told to overwrite them.
          Copy: ({ from, to }) =>
            Effect.andThen(makeParent(to), fs.copy(from, to, { overwrite: true })),
          Remove: ({ path: target }) => fs.remove(target, { recursive: true, force: true }),
        }),
      });
    }),
  );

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
 * import { Effect } from "effect"
 * import { Draft, Output } from "@camocado/clikit"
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
  Effect.map(Effect.all([show, madeLine]), ([s, made]): ReadonlyArray<string> => {
    if (result.changes.length === 0 && result.runs.length === 0) {
      return [];
    }
    return result.dryRun
      ? [
          `${s.tag("dry run", s.style.caution)} nothing written. Would:`,
          ...result.changes.map(
            Change.Change.match({
              Copy: ({ from, to }) =>
                `  ${s.label("copy", s.style.addition)} ${s.path(from)} -> ${s.path(to)}`,
              Create: ({ path }) => `  ${s.label("create", s.style.addition)} ${s.path(path)}`,
              Update: ({ path }) => `  ${s.label("update", s.style.alteration)} ${s.path(path)}`,
              Remove: ({ path }) => `  ${s.label("remove", s.style.danger)} ${s.path(path)}`,
            }),
          ),
          ...result.runs.map(
            (label) => `  ${s.label("run", Function.identity)} ${s.style.code(label)}`,
          ),
        ]
      : result.changes.filter((change) => change._tag !== "Copy").map(made);
  });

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
