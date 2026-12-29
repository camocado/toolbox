/**
 * Files and directories held in memory behind Effect's `FileSystem`, for
 * testing code that reads the disk without a temporary folder.
 *
 * It behaves as Node's does, failures included, for what it supports: reading,
 * listing, writing and removing files, `stat`, `glob` and temporary
 * directories. There are no symlinks, file modes, open file handles or streams.
 * A method it doesn't support is a defect that names the method, so a gap in it
 * never looks like a result: test what needs one on a real disk.
 *
 * @since 1.0.0
 */
import * as ByteSize from "effect/ByteSize";
import * as Context from "effect/Context";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PlatformError from "effect/PlatformError";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";
import * as Paths from "../internal/paths.ts";

/** Why a use of a path fails, which decides the error it gives. */
type Refusal =
  | {
      /** Why it fails, as `PlatformError` has it, such as `"PermissionDenied"`. */
      readonly reason: PlatformError.SystemErrorTag;
      /** Whether the error names the path, as it does unless given. */
      readonly namesPath?: boolean;
    }
  | {
      /** It fails as a rejected argument, whose error has no path to name. */
      readonly reason: PlatformError.BadArgument["_tag"];
      /** Never given, as there is no path to leave out. */
      readonly namesPath?: never;
    };

/**
 * A failure to force on the files in memory.
 *
 * @category models
 * @since 1.0.0
 */
export type Failure = Refusal & {
  /** The absolute path whose next use fails. */
  readonly path: string;
  /** The one use that fails, a read of the file or a write to it, or any use unless given. */
  readonly method?: "readFile" | "writeFile";
};

/**
 * What a test does to the files in memory that a program can't.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /** Makes the next use of a path fail with a reason: see `failNext`. */
  readonly failNext: (failure: Failure) => Effect.Effect<void>;
}

/**
 * The files in memory, as a test controls them. Code under test reads them
 * through Effect's `FileSystem`.
 *
 * @category services
 * @since 1.0.0
 */
export class TestFileSystem extends Context.Service<TestFileSystem, Service>()(
  "@camocado/clikit/testing/TestFileSystem",
) {}

type Reason = Refusal["reason"];

/** What is at a path. */
type Entry = Data.TaggedEnum<{
  File: { readonly contents: Uint8Array };
  Directory: { readonly entries: Map<string, Entry> };
}>;
const Entry = Data.taggedEnum<Entry>();
type Directory = Data.TaggedEnum.Value<Entry, "Directory">;

const emptyDirectory = () => Entry.Directory({ entries: new Map() });

/** Where temporary directories go, made with the first one that names no other place. */
const TEMP = "/tmp";

/** The methods whose path is made from a directory and a prefix, each `.` and `..` worked out, before Node sees it. */
const TEMPORARY: ReadonlySet<keyof FileSystem.FileSystem> = new Set([
  "makeTempDirectory",
  "makeTempDirectoryScoped",
] as const);

/** The methods for which Effect's Node `FileSystem` gives a rejected argument as a system error. */
const LISTING: ReadonlySet<keyof FileSystem.FileSystem> = new Set([
  "readDirectory",
  "readDirectoryEntries",
] as const);

/** Whether `path` has a NUL in it, which Node refuses before it looks for anything. */
const hasNul = (path: string) => path.includes("\0");

const isDrive = (name: string) => /^[A-Za-z]:$/.test(name);

/**
 * The names from the root down to `path`, a Windows drive being the first of
 * them, and those down to each place it takes a `.` or `..` from.
 */
const parse = (path: string) => {
  const names: Array<string> = [];
  const stepsFrom: Array<ReadonlyArray<string>> = [];
  for (const step of Paths.split(path)) {
    if (step === "." || step === "..") stepsFrom.push([...names]);
    if (step === "..") names.pop();
    else if (step !== "" && step !== ".") names.push(step);
  }
  return { names, stepsFrom };
};

const pathOf = ([first = "", ...rest]: ReadonlyArray<string>) =>
  isDrive(first) ? `${first}\\${rest.join("\\")}` : `/${[first, ...rest].join("/")}`;

/** What a directory holds by name, and with `deep` what its directories hold, each below its own. */
const namesIn = (directory: Directory, deep: boolean): Array<string> =>
  [...directory.entries].flatMap(([name, entry]) => [
    name,
    ...(deep && entry._tag === "Directory"
      ? namesIn(entry, deep).map((below) => `${name}/${below}`)
      : []),
  ]);

const infoOf = (entry: Entry): FileSystem.File.Info => ({
  type: entry._tag,
  size: ByteSize.bytes(entry._tag === "File" ? entry.contents.length : 0),
  mode: 0,
  dev: 0n,
  ino: Option.none(),
  nlink: Option.none(),
  uid: Option.none(),
  gid: Option.none(),
  rdev: Option.none(),
  blksize: Option.none(),
  blocks: Option.none(),
  mtime: Option.none(),
  atime: Option.none(),
  birthtime: Option.none(),
});

const because = (reason: Reason) => Effect.fail<Refusal>({ reason });

const unsupported = (what: string) => new Error(`TestFileSystem doesn't support ${what}`);

/** `path`, parsed, or a defect when it starts from a current folder, which there isn't. */
const absolute = (path: string) =>
  /^([/\\]|[A-Za-z]:)/.test(path)
    ? Effect.succeed(parse(path))
    : Effect.die(unsupported(`a path that isn't absolute, "${path}"`));

const make = Effect.fnUntraced(function* (files: Readonly<Record<string, string>>) {
  const root = emptyDirectory();
  /** The failure each path is set to have, by the path as `pathOf` writes it. */
  const failures = new Map<string, Failure>();
  let temporaries = 0;

  const lookUp = Effect.fnUntraced(function* (
    names: ReadonlyArray<string>,
  ): Effect.fn.Return<Entry, Refusal> {
    let entry: Entry = root;
    for (const name of names) {
      if (entry._tag === "File") return yield* because("BadResource");
      const next = entry.entries.get(name);
      if (next === undefined) return yield* because("NotFound");
      entry = next;
    }
    return entry;
  });

  const directoryAt = Effect.fnUntraced(function* (names: ReadonlyArray<string>) {
    const entry = yield* lookUp(names);
    return entry._tag === "Directory" ? entry : yield* because("BadResource");
  });

  const fileAt = Effect.fnUntraced(function* (names: ReadonlyArray<string>) {
    const entry = yield* lookUp(names);
    return entry._tag === "File" ? entry : yield* because("BadResource");
  });

  const isFile = (names: ReadonlyArray<string>) =>
    fileAt(names).pipe(
      Effect.as(true),
      Effect.orElseSucceed(() => false),
    );

  /**
   * One use of `path` by `method`: `use` gets the names down to it, and fails
   * with a `Refusal`, which becomes the error Effect's `FileSystem` gives.
   * It isn't called when the path was set to fail, or can't be followed.
   */
  const at = <A>(
    method: keyof FileSystem.FileSystem,
    path: string,
    use: (names: ReadonlyArray<string>) => Effect.Effect<A, Refusal>,
  ) =>
    Effect.gen(function* () {
      const { names, stepsFrom } = yield* absolute(path);
      const forced = failures.get(pathOf(names));
      if (forced !== undefined && (forced.method ?? method) === method) {
        failures.delete(pathOf(names));
        return yield* Effect.fail(forced);
      }
      if (hasNul(path) && !TEMPORARY.has(method))
        return yield* because(LISTING.has(method) ? "Unknown" : "BadArgument");
      if (method === "realPath") {
        // Node looks up what each `.` and `..` is taken from, and lets it be a file.
        yield* Effect.forEach(stepsFrom, lookUp, { concurrency: 1, discard: true });
      } else if (!TEMPORARY.has(method)) {
        yield* Effect.forEach(stepsFrom, directoryAt, { concurrency: 1, discard: true });
        if (Paths.endsInSeparator(path) && (yield* isFile(names)))
          return yield* because("BadResource");
      }
      return yield* use(names);
    }).pipe(
      Effect.mapError(({ reason, namesPath = true }) =>
        reason === "BadArgument"
          ? PlatformError.badArgument({ module: "FileSystem", method })
          : PlatformError.systemError({
              _tag: reason,
              module: "FileSystem",
              method,
              pathOrDescriptor: namesPath ? path : undefined,
            }),
      ),
    );

  /** The directory a path is in, and its name there. The root is in none, so it fails with `atRoot`. */
  const placeOf = Effect.fnUntraced(function* (names: ReadonlyArray<string>, atRoot: Reason) {
    const name = names.at(-1);
    if (name === undefined) return yield* because(atRoot);
    const { entries } = yield* directoryAt(names.slice(0, -1));
    return { entries, name };
  });

  /** Makes every directory down to the last of `names` that isn't there. */
  const makeAll = Effect.fnUntraced(function* (
    names: ReadonlyArray<string>,
  ): Effect.fn.Return<void, Refusal> {
    let directory = root;
    for (const [index, name] of names.entries()) {
      const next = directory.entries.get(name) ?? emptyDirectory();
      if (next._tag === "File") {
        return yield* because(index === names.length - 1 ? "AlreadyExists" : "BadResource");
      }
      directory.entries.set(name, next);
      directory = next;
    }
  });

  const makeDirectory: FileSystem.FileSystem["makeDirectory"] = (path, options) =>
    at("makeDirectory", path, (names) =>
      options?.recursive === true
        ? makeAll(names)
        : Effect.gen(function* () {
            const { entries, name } = yield* placeOf(names, "AlreadyExists");
            if (entries.has(name)) return yield* because("AlreadyExists");
            entries.set(name, emptyDirectory());
          }),
    );

  const makeTempDirectory =
    (method: "makeTempDirectory" | "makeTempDirectoryScoped") =>
    (options?: Parameters<FileSystem.FileSystem["makeTempDirectory"]>[0]) =>
      at(
        method,
        options?.directory ?? TEMP,
        Effect.fnUntraced(function* (names) {
          temporaries += 1;
          const suffix = String(temporaries).padStart(6, "0");
          // Parsed again, since a prefix may lead into a folder.
          const made = parse(`${pathOf(names)}/${options?.prefix ?? ""}${suffix}`).names;
          if (made.some(hasNul)) return yield* because("BadArgument");
          if (options?.directory === undefined) yield* makeAll(names);
          const { entries, name } = yield* placeOf(made, "AlreadyExists");
          entries.set(name, emptyDirectory());
          return pathOf(made);
        }),
      );

  const remove: FileSystem.FileSystem["remove"] = (path, options) => {
    const removed = at(
      "remove",
      path,
      Effect.fnUntraced(function* (names) {
        const { entries, name } = yield* placeOf(names, "Busy");
        const entry = entries.get(name);
        if (entry === undefined) return yield* because("NotFound");
        const holds = entry._tag === "Directory" && entry.entries.size > 0;
        if (holds && options?.recursive !== true) return yield* because("DirectoryNotEmpty");
        entries.delete(name);
      }),
    );
    return options?.force === true
      ? Effect.catchReason(removed, "PlatformError", "NotFound", () => Effect.void)
      : removed;
  };

  const dies = (method: keyof FileSystem.FileSystem) => () => Effect.die(unsupported(method));

  const fs: FileSystem.FileSystem = {
    ...FileSystem.make({
      access: (path) => at("access", path, (names) => Effect.asVoid(lookUp(names))),
      chmod: dies("chmod"),
      chown: dies("chown"),
      copy: dies("copy"),
      copyFile: dies("copyFile"),
      link: dies("link"),
      lstat: (path) => at("lstat", path, (names) => Effect.map(lookUp(names), infoOf)),
      makeDirectory,
      makeTempDirectory: makeTempDirectory("makeTempDirectory"),
      makeTempDirectoryScoped: (options) =>
        Effect.acquireRelease(makeTempDirectory("makeTempDirectoryScoped")(options), (directory) =>
          Effect.orDie(remove(directory, { recursive: true, force: true })),
        ),
      makeTempFile: dies("makeTempFile"),
      makeTempFileScoped: dies("makeTempFileScoped"),
      open: dies("open"),
      readDirectory: (path, options) =>
        at("readDirectory", path, (names) =>
          Effect.map(directoryAt(names), (directory) =>
            namesIn(directory, options?.recursive === true),
          ),
        ),
      readDirectoryEntries: (path) =>
        at("readDirectoryEntries", path, (names) =>
          Effect.map(directoryAt(names), ({ entries }) =>
            [...entries].map(([name, { _tag: type }]) => ({ name, type })),
          ),
        ),
      readFile: (path) =>
        at("readFile", path, (names) =>
          Effect.map(fileAt(names), ({ contents }) => contents.slice()),
        ),
      // With no symlinks, nothing there is a link: Node gives "Unknown" for what isn't one.
      readLink: (path) =>
        at("readLink", path, (names) => Effect.andThen(lookUp(names), because("Unknown"))),
      realPath: (path) => at("realPath", path, (names) => Effect.as(lookUp(names), pathOf(names))),
      remove,
      rename: dies("rename"),
      stat: (path) => at("stat", path, (names) => Effect.map(lookUp(names), infoOf)),
      symlink: dies("symlink"),
      truncate: dies("truncate"),
      utimes: dies("utimes"),
      watch: () => Stream.die(unsupported("watch")),
      writeFile: (path, data, options) =>
        options?.flag !== undefined && options.flag !== "w"
          ? Effect.die(unsupported(`writeFile with the flag "${options.flag}"`))
          : at(
              "writeFile",
              path,
              Effect.fnUntraced(function* (names) {
                const { entries, name } = yield* placeOf(names, "BadResource");
                if (entries.get(name)?._tag === "Directory" || Paths.endsInSeparator(path)) {
                  return yield* because("BadResource");
                }
                entries.set(name, Entry.File({ contents: data.slice() }));
              }),
            ),
    }),
    // Both are made from `open`, which would be the one named.
    sink: () => Sink.die(unsupported("sink")),
    stream: () => Stream.die(unsupported("stream")),
  };

  yield* Effect.forEach(
    Object.entries(files),
    ([path, text]) =>
      at("makeDirectory", path, (names) => makeAll(names.slice(0, -1))).pipe(
        Effect.andThen(fs.writeFileString(path, text)),
      ),
    { concurrency: 1, discard: true },
  ).pipe(Effect.orDie);

  const failNext = Effect.fn("TestFileSystem.failNext")(function* (failure: Failure) {
    failures.set(pathOf((yield* absolute(failure.path)).names), failure);
  });

  return Context.make(FileSystem.FileSystem, fs).pipe(Context.add(TestFileSystem, { failNext }));
});

/**
 * Files held in memory, for tests, as Effect's `FileSystem`: `files` maps each
 * absolute path to its text, and the directories holding them are there too.
 *
 * **Details**
 *
 * It has a root and what is put there, so there is no current folder, and a
 * path that isn't absolute is a defect. `/` and `\` both go between names. A
 * `.` or `..` steps from a directory that has to be there, as on a disk, though
 * here a recursive `makeDirectory` doesn't make it. As with Node, `realPath`
 * steps from a file too, and `makeTempDirectory` from what isn't there.
 * `makeTempDirectory` makes its directories in `/tmp` unless told where. A path
 * with a NUL in it is refused, as Node refuses it, and is a defect in `files`.
 *
 * A write takes a mode and drops it, and any flag but `"w"` is a defect.
 * `stat` gives what is at a path and its size: the mode it gives is always 0,
 * and it has no times.
 *
 * **Gotchas**
 *
 * Put `Layer.fresh(Draft.layerFileSystem)` on it, as the example does. Effect
 * builds a constant layer once and shares it with all that is nested inside, so
 * a test that gives itself `Draft.layerFileSystem`, in a block that did too, has
 * the block's Draft, over the block's files.
 *
 * **Example** (Code that reads the disk directly and through the Draft)
 *
 * ```ts
 * import * as Layer from "effect/Layer"
 * import * as Path from "effect/Path"
 * import * as Draft from "@camocado/clikit/Draft"
 * import * as TestFileSystem from "@camocado/clikit/testing/TestFileSystem"
 *
 * const disk = TestFileSystem.layer({ files: { "/repo/README.md": "# Repo" } })
 *
 * // Both see the same files.
 * const layer = Layer.fresh(Draft.layerFileSystem).pipe(
 *   Layer.provideMerge(Layer.merge(disk, Path.layer))
 * )
 * ```
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = (options: {
  /** Each absolute path, mapped to the file's text. */
  readonly files: Readonly<Record<string, string>>;
}): Layer.Layer<FileSystem.FileSystem | TestFileSystem> => Layer.effectContext(make(options.files));

/**
 * Makes the next use of `path` fail with `reason`, whichever method uses it, or
 * the next by `method` alone. The one after works again.
 *
 * **Details**
 *
 * The error names the method that was used, and the path unless `namesPath` is
 * `false`. The reason `"BadArgument"` gives a rejected argument, and that names no
 * path either. A path with a NUL in it is refused without being set to fail.
 *
 * **Gotchas**
 *
 * A use is any read or write of that path itself, `exists` included, and not of
 * what is in it. The Draft reads a file before it writes it, so to fail the
 * write, give `"writeFile"` as the `method`. A path has one failure set at a
 * time, so setting another before the first is used replaces it.
 *
 * **Example** (A file that can't be read)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as FileSystem from "effect/FileSystem"
 * import * as TestFileSystem from "@camocado/clikit/testing/TestFileSystem"
 *
 * const program = Effect.gen(function* () {
 *   const fs = yield* FileSystem.FileSystem
 *   yield* TestFileSystem.failNext({ path: "/repo/README.md", reason: "PermissionDenied" })
 *   return yield* fs.readFileString("/repo/README.md") // fails with PermissionDenied
 * })
 * ```
 *
 * **Example** (An error that names no path, and a rejected argument)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as FileSystem from "effect/FileSystem"
 * import * as TestFileSystem from "@camocado/clikit/testing/TestFileSystem"
 *
 * const path = "/repo/README.md"
 *
 * const pathless = Effect.gen(function* () {
 *   const fs = yield* FileSystem.FileSystem
 *   yield* TestFileSystem.failNext({ path, reason: "Unknown", namesPath: false })
 *   return yield* fs.readFileString(path) // fails with Unknown, naming no path
 * })
 *
 * const rejected = Effect.gen(function* () {
 *   const fs = yield* FileSystem.FileSystem
 *   yield* TestFileSystem.failNext({ path, reason: "BadArgument" })
 *   return yield* fs.readFileString(path) // fails with BadArgument
 * })
 * ```
 *
 * @category utils
 * @since 1.0.0
 */
export const failNext = (failure: Failure): Effect.Effect<void, never, TestFileSystem> =>
  TestFileSystem.use((disk) => disk.failNext(failure));
