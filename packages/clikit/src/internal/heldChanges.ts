/**
 * A run's held changes, the whole of the Draft: the ordered list of them, reads
 * that see them, a rewrite of a file merged into its earlier write while nothing
 * in between touches it, the after-commit actions, and `commit`, which applies
 * the changes in order and removes the directories it made when one fails.
 *
 * It works over Effect's `FileSystem` alone, so the Draft in memory,
 * `TestDraft.layer`, is this one over files in memory.
 */
import * as Array from "effect/Array";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Predicate from "effect/Predicate";
import * as Ref from "effect/Ref";
import * as CliError from "effect/cli/CliError";
import * as Change from "../Change.ts";
import * as CliKitError from "../CliKitError.ts";
import type * as Draft from "../Draft.ts";
import { DryRun } from "../DryRun.ts";
import { Committed } from "./committed.ts";
import * as DraftWatch from "./draftWatch.ts";
import * as Paths from "./paths.ts";

/** One change a Draft holds. Every path is absolute. */
type HeldChange = Data.TaggedEnum<{
  /** Write `contents` to the file at `path`, making the directories it needs. */
  Write: {
    readonly path: string;
    readonly contents: string;
    /** Whether the file wasn't there before the command, so the write creates it. */
    readonly created: boolean;
  };
  /** Remove the file or directory at `path`, and all it holds, if it is there. */
  Remove: { readonly path: string };
}>;
const HeldChange = Data.taggedEnum<HeldChange>();

/** Recovers from nothing being there with `orElse`; any other failure passes through. */
const ifNotFound =
  <B, E2, R2>(orElse: () => Effect.Effect<B, E2, R2>) =>
  <A, R>(self: Effect.Effect<A, PlatformError.PlatformError, R>) =>
    Effect.catchReason(self, "PlatformError", "NotFound", orElse);

const isTooLong = (cause: unknown) =>
  Predicate.hasProperty(cause, "code") && cause.code === "ENAMETOOLONG";

/**
 * The files on the disk, where nothing exists at a path nothing can be at: one
 * through a file, with a NUL in it, or with a name too long. The disk refuses
 * these rather than not finding them. Any other refusal is a failure, since
 * something may be there.
 */
const onDisk = (fs: FileSystem.FileSystem): DraftWatch.Reads => ({
  readFileString: (path) => fs.readFileString(path),
  readDirectory: (path) => fs.readDirectory(path),
  exists: (path) =>
    fs.exists(path).pipe(
      Effect.catchReasons("PlatformError", {
        BadArgument: () => Effect.succeed(false),
        BadResource: () => Effect.succeed(false),
        Unknown: (reason, error) =>
          isTooLong(reason.cause) ? Effect.succeed(false) : Effect.fail(error),
      }),
    ),
});

/** A directory's names, or none when nothing is there. */
const listing = (reads: DraftWatch.Reads, dir: string) =>
  reads.readDirectory(dir).pipe(
    Effect.asSome,
    ifNotFound(() => Effect.succeedNone),
  );

/**
 * Whether the directory above `path` lists it. A symlink that leads nowhere is
 * listed, though reading whether it exists follows it, and finds nothing.
 */
const isListed = Effect.fnUntraced(function* (reads: DraftWatch.Reads, path: string) {
  const [dir] = Paths.parentsOf(path);
  if (dir === undefined) return false;
  const names = yield* listing(reads, dir);
  return Option.exists(names, (all) => all.includes(Paths.nameIn({ dir, path })));
});

/** The files as `earlier` reads them, with `change` applied. */
const overlay = (earlier: DraftWatch.Reads, change: HeldChange): DraftWatch.Reads =>
  HeldChange.$match(change, {
    Write: ({ path, contents }): DraftWatch.Reads => ({
      readFileString: (p) => (p === path ? Effect.succeed(contents) : earlier.readFileString(p)),
      exists: (p) => (Paths.isWithin({ dir: p, path }) ? Effect.succeed(true) : earlier.exists(p)),
      readDirectory: (p) =>
        Paths.isInside({ dir: p, path })
          ? Effect.map(listing(earlier, p), (names) => [
              ...Option.getOrElse(names, () => []),
              Paths.nameIn({ dir: p, path }),
            ])
          : earlier.readDirectory(p),
    }),
    Remove: ({ path }): DraftWatch.Reads => ({
      readFileString: (p) =>
        Paths.isWithin({ dir: path, path: p })
          ? Paths.notFound({ method: "readFileString", path: p })
          : earlier.readFileString(p),
      exists: (p) =>
        Paths.isWithin({ dir: path, path: p }) ? Effect.succeed(false) : earlier.exists(p),
      readDirectory: (p) =>
        Paths.isWithin({ dir: path, path: p })
          ? Paths.notFound({ method: "readDirectory", path: p })
          : Paths.isChild({ dir: p, path })
            ? Effect.map(earlier.readDirectory(p), (names) =>
                names.filter((name) => name !== Paths.nameIn({ dir: p, path })),
              )
            : earlier.readDirectory(p),
    }),
  });

/** Whether a held change writes or removes `path`, so a later write can't move before it. */
const touches = (change: HeldChange, path: string) =>
  HeldChange.$match(change, {
    Write: (write) => write.path === path,
    Remove: (remove) => Paths.isWithin({ dir: remove.path, path }),
  });

/**
 * `held` with `change` added: last, or for a rewrite of a file nothing has
 * touched since its last write, in that write's place.
 */
const placed = (held: ReadonlyArray<HeldChange>, change: HeldChange): ReadonlyArray<HeldChange> => {
  if (change._tag !== "Write") return [...held, change];
  return Array.findLastIndex(held, (earlier) => touches(earlier, change.path)).pipe(
    Option.filter((last) => held[last]?._tag === "Write"),
    Option.match({
      onNone: () => [...held, change],
      onSome: (last) => held.with(last, change),
    }),
  );
};

/**
 * `held` without its write to `path`, when that is all it does there: for a
 * write that puts the file back as it was. Nothing when a removal touches
 * `path` too, since the file then has to be written again.
 */
const withoutWrite = (held: ReadonlyArray<HeldChange>, path: string) => {
  const [only, ...others] = held.filter((change) => touches(change, path));
  return only?._tag === "Write" && others.length === 0
    ? Option.some(held.filter((change) => change !== only))
    : Option.none();
};

const changeOf = HeldChange.$match({
  Write: ({ path, created }): Change.Change =>
    created ? Change.Change.cases.Create.make({ path }) : Change.Change.cases.Update.make({ path }),
  Remove: ({ path }): Change.Change => Change.Change.cases.Remove.make({ path }),
});

type Action = Data.TaggedEnum<{
  /** One `commit` runs. */
  Run: { readonly label: string; readonly run: Effect.Effect<void, Draft.AfterCommitError> };
  /** One left for the user to run. */
  LeftToUser: { readonly label: string };
}>;
const Action = Data.taggedEnum<Action>();

/** Runs those of `actions` to run, in order; when one fails, says what `changes` were made and what is left. */
const runAll = (options: {
  readonly actions: ReadonlyArray<Action>;
  readonly changes: ReadonlyArray<Change.Change>;
}) =>
  Effect.forEach(
    options.actions,
    (action, index) =>
      action._tag === "LeftToUser"
        ? Effect.void
        : Effect.mapError(action.run, (cause) =>
            CliKitError.AfterCommitFailed.make({
              problem: cause[CliError.userMessage],
              changes: options.changes,
              userRuns: options.actions
                .filter(({ _tag }, at) => at >= index || _tag === "LeftToUser")
                .map(({ label }) => label),
              cause,
            }),
          ),
    { concurrency: 1, discard: true },
  );

interface State {
  readonly held: ReadonlyArray<HeldChange>;
  readonly actions: ReadonlyArray<Action>;
}

const empty: State = { held: [], actions: [] };

/**
 * A Draft over Effect's `FileSystem`: its reads see the run's held changes,
 * falling through to the files as they are, and its commit applies them.
 *
 * @internal
 */
export const make = Effect.gen(function* (): Effect.fn.Return<
  Draft.Service,
  never,
  FileSystem.FileSystem | Path.Path
> {
  const fs = yield* FileSystem.FileSystem;
  const { dirname } = yield* Path.Path;
  const disk = onDisk(fs);
  const state = yield* Ref.make<State>(empty);
  /** The files as this run has left them. */
  const view = Ref.get(state).pipe(Effect.map((s) => s.held.reduce(overlay, disk)));

  /** Holds `change`, or drops the write it undoes when it puts a file back as it was. */
  const hold = Effect.fnUntraced(function* (change: HeldChange) {
    const { beforeChange } = yield* DraftWatch.Watch;
    yield* beforeChange(change.path, view);
    const { held } = yield* Ref.get(state);
    // Read only with a write to undo: what is on the disk may be a directory this run removed.
    const putsBack =
      change._tag === "Write" &&
      !change.created &&
      Option.isSome(withoutWrite(held, change.path)) &&
      (yield* fs.readFileString(change.path)) === change.contents;
    yield* Ref.update(state, (s) => ({
      ...s,
      held: putsBack
        ? Option.getOrElse(withoutWrite(s.held, change.path), () => placed(s.held, change))
        : placed(s.held, change),
    }));
  });

  const queue = (action: Action) =>
    Ref.update(state, (s) => ({ ...s, actions: [...s.actions, action] }));

  /**
   * The outermost directory `change` makes: for a write, the highest missing one
   * above its file. Read just before the change applies; none when all of them
   * are there already.
   */
  const madeBy = Effect.fnUntraced(function* (change: HeldChange) {
    const paths = HeldChange.$match(change, {
      Write: ({ path }) => Paths.parentsOf(path),
      Remove: () => [],
    });
    let made: string | undefined;
    for (const dir of paths) {
      if (yield* fs.exists(dir)) break;
      made = dir;
    }
    return made;
  });

  const applyOne = HeldChange.$match({
    // A new script can be run by its path at once. One already there keeps its mode.
    Write: ({ path, contents }) =>
      Effect.andThen(
        fs.makeDirectory(dirname(path), { recursive: true }),
        fs.writeFileString(path, contents, contents.startsWith("#!") ? { mode: 0o755 } : {}),
      ),
    Remove: ({ path }) => fs.remove(path, { recursive: true, force: true }),
  });

  /** Applies `held` in order; when one fails, removes the directories they made. */
  const apply = Effect.fnUntraced(function* (held: ReadonlyArray<HeldChange>) {
    const made = yield* Ref.make<ReadonlyArray<string>>([]);
    const undoMade = Ref.get(made).pipe(
      Effect.flatMap((dirs) =>
        Effect.forEach(
          dirs.toReversed(),
          (path) => applyOne(HeldChange.Remove({ path })).pipe(Effect.ignore),
          { concurrency: 1, discard: true },
        ),
      ),
    );
    const applyAndRecord = Effect.fnUntraced(function* (change: HeldChange) {
      const dir = yield* madeBy(change);
      if (dir !== undefined) yield* Ref.update(made, (dirs) => [...dirs, dir]);
      yield* applyOne(change);
    });
    yield* Effect.forEach(held, applyAndRecord, { concurrency: 1, discard: true }).pipe(
      Effect.onError(() => undoMade),
    );
  });

  return {
    readFileString: Effect.fn("Draft.readFileString")(function* (path: string) {
      return yield* (yield* view).readFileString(Paths.withoutTrailingSeparator(path));
    }),
    exists: Effect.fn("Draft.exists")(function* (path: string) {
      return yield* (yield* view).exists(Paths.withoutTrailingSeparator(path));
    }),
    readDirectory: Effect.fn("Draft.readDirectory")(function* (path: string) {
      const names = yield* (yield* view).readDirectory(Paths.withoutTrailingSeparator(path));
      return [...new Set(names)].sort();
    }),
    writeFileString: Effect.fn("Draft.writeFileString")(function* (path: string, contents: string) {
      const file = Paths.withoutTrailingSeparator(path);
      const now = yield* (yield* view)
        .readFileString(file)
        .pipe(ifNotFound(() => Effect.undefined));
      if (now !== contents) {
        const created = !(yield* fs.exists(file));
        yield* hold(HeldChange.Write({ path: file, contents, created }));
      }
    }),
    remove: Effect.fn("Draft.remove")(function* (path: string) {
      const target = Paths.withoutTrailingSeparator(path);
      const reads = yield* view;
      if ((yield* reads.exists(target)) || (yield* isListed(reads, target))) {
        yield* hold(HeldChange.Remove({ path: target }));
      }
    }),
    changes: Ref.get(state).pipe(Effect.map(({ held }) => held.map(changeOf))),
    afterCommitAction: Effect.fn("Draft.afterCommitAction")(function* <
      E extends Draft.AfterCommitError,
      R,
    >(
      label: string,
      action: Effect.Effect<void, E, R>,
      options: { readonly leaveToUser?: boolean } = {},
    ) {
      const context = yield* Effect.context<R>();
      yield* queue(
        options.leaveToUser === true
          ? Action.LeftToUser({ label })
          : Action.Run({ label, run: Effect.provideContext(action, context) }),
      );
    }),
    commit: Effect.gen(function* () {
      const dryRun = yield* DryRun;
      const { beforeCommit } = yield* DraftWatch.Watch;
      yield* beforeCommit({ before: disk, after: yield* view });
      const { held, actions } = yield* Ref.getAndSet(state, empty);
      const changes = held.map(changeOf);
      if (!dryRun) {
        yield* apply(held);
        yield* runAll({ actions, changes });
      }
      return Committed.make({
        dryRun,
        changes,
        runs: actions.filter(Action.$is("Run")).map(({ label }) => label),
        userRuns: actions.filter(Action.$is("LeftToUser")).map(({ label }) => label),
      });
    }).pipe(Effect.withSpan("Draft.commit")),
  };
});
