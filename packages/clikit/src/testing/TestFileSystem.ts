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
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as PlatformError from "effect/PlatformError";
import * as Sink from "effect/Sink";
import * as Stream from "effect/Stream";

/**
 * A failure to force on the files in memory.
 *
 * @category models
 * @since 1.0.0
 */
export interface Failure {
  /** The absolute path whose next use fails. */
  readonly path: string;
  /** Why it fails, as `PlatformError` has it, such as `"PermissionDenied"`. */
  readonly reason: PlatformError.SystemErrorTag;
}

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

type Reason = PlatformError.SystemErrorTag;

interface File {
  readonly _tag: "File";
  readonly contents: Uint8Array;
}
interface Directory {
  readonly _tag: "Directory";
  readonly entries: Map<string, Entry>;
}
/** What is at a path. */
type Entry = File | Directory;

const emptyDirectory = (): Directory => ({ _tag: "Directory", entries: new Map() });

/** Where temporary directories go, made with the first one that names no other place. */
const TEMP = "/tmp";

const isDrive = (name: string) => /^[A-Za-z]:$/.test(name);

/** The names from the root down to `path`, a Windows drive being the first of them. */
const namesOf = (path: string) => {
  const names: Array<string> = [];
  for (const name of path.split(/[/\\]/)) {
    if (name === "..") names.pop();
    else if (name !== "" && name !== ".") names.push(name);
  }
  return names;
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

const because = (reason: Reason) => Effect.fail(reason);

const unsupported = (what: string) => new Error(`TestFileSystem doesn't support ${what}`);

/** The names down to `path`, or a defect when it starts from a current folder, which there isn't. */
const absolute = (path: string) =>
  /^([/\\]|[A-Za-z]:)/.test(path)
    ? Effect.succeed(namesOf(path))
    : Effect.die(unsupported(`a path that isn't absolute, "${path}"`));

const make = Effect.fnUntraced(function* (files: Readonly<Record<string, string>>) {
  const root = emptyDirectory();
  /** Why the next use of a path fails, by the path as `pathOf` writes it. */
  const failures = new Map<string, Reason>();
  let temporaries = 0;

  /**
   * One use of `path` by `method`: `use` gets the names down to it, and fails
   * with the reason alone, which becomes the error Effect's `FileSystem` gives.
   * It isn't called when the path was set to fail.
   */
  const at = <A>(
    method: keyof FileSystem.FileSystem,
    path: string,
    use: (names: ReadonlyArray<string>) => Effect.Effect<A, Reason>,
  ) =>
    absolute(path).pipe(
      Effect.flatMap((names) => {
        const forced = failures.get(pathOf(names));
        failures.delete(pathOf(names));
        return forced === undefined ? use(names) : because(forced);
      }),
      Effect.mapError((reason) =>
        PlatformError.systemError({
          _tag: reason,
          module: "FileSystem",
          method,
          pathOrDescriptor: path,
        }),
      ),
    );

  const lookUp = Effect.fnUntraced(function* (
    names: ReadonlyArray<string>,
  ): Effect.fn.Return<Entry, Reason> {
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
  ): Effect.fn.Return<void, Reason> {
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
          if (options?.directory === undefined) yield* makeAll(names);
          const { entries } = yield* directoryAt(names);
          temporaries += 1;
          const name = `${options?.prefix ?? ""}${String(temporaries).padStart(6, "0")}`;
          entries.set(name, emptyDirectory());
          return pathOf([...names, name]);
        }),
      );

  const remove: FileSystem.FileSystem["remove"] = (path, options) =>
    at("remove", path, (names) =>
      Effect.gen(function* () {
        const { entries, name } = yield* placeOf(names, "Busy");
        const entry = entries.get(name);
        if (entry === undefined) return yield* because("NotFound");
        const holds = entry._tag === "Directory" && entry.entries.size > 0;
        if (holds && options?.recursive !== true) return yield* because("DirectoryNotEmpty");
        entries.delete(name);
      }).pipe(
        Effect.catchIf(
          (reason) => options?.force === true && reason === "NotFound",
          () => Effect.void,
        ),
      ),
    );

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
                if (entries.get(name)?._tag === "Directory") return yield* because("BadResource");
                entries.set(name, { _tag: "File", contents: data.slice() });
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

  const failNext: Service["failNext"] = ({ path, reason }) =>
    Effect.map(absolute(path), (names) => void failures.set(pathOf(names), reason));

  return Context.make(FileSystem.FileSystem, fs).pipe(Context.add(TestFileSystem, { failNext }));
});

/**
 * Files held in memory, for tests, as Effect's `FileSystem`: `files` maps each
 * absolute path to its text, and the directories holding them are there too.
 *
 * **Details**
 *
 * It has a root and what is put there, so there is no current folder, and a
 * path that isn't absolute is a defect. `/` and `\` both go between names.
 * `makeTempDirectory` makes its directories in `/tmp` unless told where.
 *
 * A write takes a mode and drops it, and any flag but `"w"` is a defect.
 * `stat` gives what is at a path and its size: the mode it gives is always 0,
 * and it has no times.
 *
 * **Gotchas**
 *
 * Effect builds a layer once for all it is given to. Inside a block that has a
 * Draft already, `Draft.layerFileSystem` is that one, over its files: give the
 * test `Layer.fresh(Draft.layerFileSystem)`.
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
 * const layer = Draft.layerFileSystem.pipe(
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
 * Makes the next use of `path` fail with `reason`, whichever method uses it.
 * The one after works again.
 *
 * **Gotchas**
 *
 * A use is any read or write of that path itself, `exists` included, and not of
 * what is in it. The Draft reads a file before it holds a change to it, so to
 * fail the write, call this between the change and the commit.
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
 * @category testing
 * @since 1.0.0
 */
export const failNext = (failure: Failure): Effect.Effect<void, never, TestFileSystem> =>
  TestFileSystem.use((disk) => disk.failNext(failure));
