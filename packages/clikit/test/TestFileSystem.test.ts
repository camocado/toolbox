import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as TestFileSystem from "@camocado/clikit/testing/TestFileSystem";
import * as NodeFileSystem from "@effect/platform-node/NodeFileSystem";
import { expect, layer } from "@effect/vitest";
import * as ByteSize from "effect/ByteSize";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as PlatformError from "effect/PlatformError";
import type * as Scope from "effect/Scope";
import * as Stream from "effect/Stream";

/**
 * One suite over the files in memory and over Node's in a temporary folder, so
 * the fake can't drift from the disk it stands for. What only the fake has, the
 * files it is given, a forced failure and what it doesn't support, is after it.
 */

const disks: ReadonlyArray<readonly [string, Layer.Layer<FileSystem.FileSystem>]> = [
  ["TestFileSystem", TestFileSystem.layer({ files: {} })],
  ["Node's FileSystem", NodeFileSystem.layer],
];

/**
 * A temporary folder holding a README, a source folder and an empty one,
 * removed when the test's scope closes; `at` gives a path inside it.
 */
const folder = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "clikit-disk-" });
  const at = (relative: string) => `${root}/${relative}`;
  yield* fs.makeDirectory(at("src/internal"), { recursive: true });
  yield* fs.makeDirectory(at("empty"));
  yield* fs.writeFileString(at("README.md"), "# Toy");
  yield* fs.writeFileString(at("src/index.ts"), "export {}");
  yield* fs.writeFileString(at("src/internal/text.ts"), "");
  return { fs, root, at };
});

/** The reason a use of the disk fails with. */
const reasonOf = <A, R>(use: Effect.Effect<A, PlatformError.PlatformError, R>) =>
  use.pipe(Effect.match({ onFailure: ({ reason }) => reason._tag, onSuccess: () => "no failure" }));

/** Why each way to read what is at a path fails there, by the method's name. */
const reads: Readonly<
  Record<string, (fs: FileSystem.FileSystem, path: string) => Effect.Effect<string>>
> = {
  access: (fs, path) => reasonOf(fs.access(path)),
  lstat: (fs, path) => reasonOf(fs.lstat(path)),
  readDirectory: (fs, path) => reasonOf(fs.readDirectory(path)),
  readDirectoryEntries: (fs, path) => reasonOf(fs.readDirectoryEntries(path)),
  readFile: (fs, path) => reasonOf(fs.readFile(path)),
  readFileString: (fs, path) => reasonOf(fs.readFileString(path)),
  readLink: (fs, path) => reasonOf(fs.readLink(path)),
  realPath: (fs, path) => reasonOf(fs.realPath(path)),
  stat: (fs, path) => reasonOf(fs.stat(path)),
};

/** Each way to change what is at a path, by what it does. */
const changes: Readonly<
  Record<
    string,
    (fs: FileSystem.FileSystem, path: string) => Effect.Effect<void, PlatformError.PlatformError>
  >
> = {
  "a write": (fs, path) => fs.writeFileString(path, ""),
  "making a directory": (fs, path) => fs.makeDirectory(path),
  "making every directory": (fs, path) => fs.makeDirectory(path, { recursive: true }),
  "a removal": (fs, path) => fs.remove(path),
  "a forced removal": (fs, path) => fs.remove(path, { force: true }),
  "a forced, recursive removal": (fs, path) => fs.remove(path, { force: true, recursive: true }),
};

/** Paths with a NUL in them, from a `folder`: Node refuses each before it looks for anything. */
const withNul = ["a\0b", "gone/a\0b", "README.md/a\0b", "a\0b/deeper", "a\0b/../README.md"];

for (const [name, disk] of disks) {
  layer(disk, { buildPerTest: true })(name, (it) => {
    it.effect("reads a file's text", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        expect(yield* fs.readFileString(at("README.md"))).toBe("# Toy");
      }),
    );

    it.effect("reads a file's bytes", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        yield* fs.writeFile(at("logo.png"), Uint8Array.of(137, 80, 0, 255));
        expect([...(yield* fs.readFile(at("logo.png")))]).toEqual([137, 80, 0, 255]);
      }),
    );

    it.effect.each(Object.entries(reads))(
      "%s fails as NotFound when nothing is there",
      ([, read]) =>
        Effect.gen(function* () {
          const { fs, at } = yield* folder;
          expect(yield* read(fs, at("gone"))).toBe("NotFound");
          expect(yield* read(fs, at("gone/deeper"))).toBe("NotFound");
        }),
    );

    it.effect.each(Object.entries(reads))("%s fails as BadResource below a file", ([, read]) =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        expect(yield* read(fs, at("README.md/deeper"))).toBe("BadResource");
      }),
    );

    it.effect(
      "fails to read a directory as a file, a file as a directory, or either as a link",
      () =>
        Effect.gen(function* () {
          const { fs, at } = yield* folder;
          expect(yield* reasonOf(fs.readFileString(at("src")))).toBe("BadResource");
          expect(yield* reasonOf(fs.readDirectory(at("README.md")))).toBe("BadResource");
          expect(yield* reasonOf(fs.readDirectoryEntries(at("README.md")))).toBe("BadResource");
          expect(yield* reasonOf(fs.readLink(at("README.md")))).toBe("Unknown");
          expect(yield* reasonOf(fs.readLink(at("src")))).toBe("Unknown");
        }),
    );

    it.effect("says whether a file or directory exists", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        expect(yield* fs.exists(at("README.md"))).toBe(true);
        expect(yield* fs.exists(at("empty"))).toBe(true);
        expect(yield* fs.exists(at("gone"))).toBe(false);
      }),
    );

    it.effect("lists the names in a directory", () =>
      Effect.gen(function* () {
        const { fs, root, at } = yield* folder;
        const names = yield* fs.readDirectory(root);
        expect(names.toSorted()).toEqual(["README.md", "empty", "src"]);
        expect(yield* fs.readDirectory(at("empty"))).toEqual([]);
      }),
    );

    it.effect("lists all a directory holds, at any depth", () =>
      Effect.gen(function* () {
        const { fs, root } = yield* folder;
        const names = yield* fs.readDirectory(root, { recursive: true });
        expect(names.toSorted()).toEqual([
          "README.md",
          "empty",
          "src",
          "src/index.ts",
          "src/internal",
          "src/internal/text.ts",
        ]);
      }),
    );

    it.effect("lists a directory's entries with what each is", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        const entries = yield* fs.readDirectoryEntries(at("src"));
        expect(entries.toSorted((a, b) => a.name.localeCompare(b.name))).toEqual([
          { name: "index.ts", type: "File" },
          { name: "internal", type: "Directory" },
        ]);
      }),
    );

    it.effect("stat gives what is at a path, and a file's size in bytes", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        yield* fs.writeFileString(at("accents.md"), "é");
        const file = yield* fs.stat(at("accents.md"));
        expect(file.type).toBe("File");
        expect(ByteSize.toBigInt(file.size)).toBe(2n);
        expect((yield* fs.stat(at("src"))).type).toBe("Directory");
        expect((yield* fs.lstat(at("README.md"))).type).toBe("File");
      }),
    );

    it.effect("takes a path with a `..`, a `.` or a doubled separator in it", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        expect(yield* fs.readFileString(at("src/.././/README.md"))).toBe("# Toy");
        const real = yield* fs.realPath(at("README.md"));
        expect(yield* fs.realPath(at("src/.././/README.md"))).toBe(real);
        expect(real.endsWith("/README.md")).toBe(true);
      }),
    );

    it.effect(
      "a read, `stat` or a write fails for a `..` or `.` after what isn't a directory, though it leads to what is there",
      () =>
        Effect.gen(function* () {
          const { fs, at } = yield* folder;
          expect(yield* reasonOf(fs.readFileString(at("gone/../README.md")))).toBe("NotFound");
          expect(yield* reasonOf(fs.stat(at("README.md/../src")))).toBe("BadResource");
          expect(yield* reasonOf(fs.readFileString(at("README.md/.")))).toBe("BadResource");
          expect(yield* reasonOf(fs.writeFileString(at("gone/../new.md"), ""))).toBe("NotFound");
          expect(yield* fs.exists(at("new.md"))).toBe(false);
        }),
    );

    it.effect("realPath fails for a `..` after what isn't there", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        expect(yield* reasonOf(fs.realPath(at("gone/../README.md")))).toBe("NotFound");
        expect(yield* reasonOf(fs.realPath(at("README.md/gone/../../src")))).toBe("BadResource");
      }),
    );

    // What comes before a `..`, a `.` or a last separator has to be there, but may be a file.
    it.effect.each([
      { path: "src/../README.md", real: "README.md" },
      { path: "README.md/../src", real: "src" },
      { path: "README.md/.", real: "README.md" },
      { path: "README.md/", real: "README.md" },
    ])("realPath takes $path to $real", ({ path, real }) =>
      Effect.gen(function* () {
        const { fs, root, at } = yield* folder;
        expect(yield* fs.realPath(at(path))).toBe(`${yield* fs.realPath(root)}/${real}`);
      }),
    );

    it.effect("a separator after a file's name fails, and leaves the file", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        expect(yield* reasonOf(fs.readFileString(at("README.md/")))).toBe("BadResource");
        expect(yield* reasonOf(fs.exists(at("README.md/")))).toBe("BadResource");
        expect(yield* reasonOf(fs.remove(at("README.md/")))).toBe("BadResource");
        expect(yield* fs.readFileString(at("README.md"))).toBe("# Toy");
      }),
    );

    it.effect("a write to a name with a separator after it makes no file", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        expect(yield* reasonOf(fs.writeFileString(at("new.md/"), ""))).not.toBe("no failure");
        expect(yield* fs.exists(at("new.md"))).toBe(false);
      }),
    );

    it.effect("a separator after a directory's name changes nothing", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        expect(yield* fs.readDirectory(at("src/internal/"))).toEqual(["text.ts"]);
        yield* fs.makeDirectory(at("docs/"));
        expect(yield* fs.exists(at("docs"))).toBe(true);
      }),
    );

    it.effect("glob finds files by a wildcard, by name and by an absolute pattern", () =>
      Effect.gen(function* () {
        const { fs, root, at } = yield* folder;
        const every = yield* fs.glob("**/*.ts", { root });
        expect(every.toSorted()).toEqual(["src/index.ts", "src/internal/text.ts"]);
        expect(yield* fs.glob("src/index.ts", { root })).toEqual(["src/index.ts"]);
        expect(yield* fs.glob("src/gone.ts", { root })).toEqual([]);
        expect(yield* fs.glob(at("src/*.ts"))).toEqual([at("src/index.ts")]);
      }),
    );

    it.effect("glob finds nothing below what isn't there", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        expect(yield* fs.glob("**/*", { root: at("gone") })).toEqual([]);
      }),
    );

    it.effect("a write takes the place of all a file held", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        yield* fs.writeFileString(at("README.md"), "#");
        expect(yield* fs.readFileString(at("README.md"))).toBe("#");
      }),
    );

    it.effect("a write takes a mode", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        yield* fs.writeFileString(at("toy"), "#!/usr/bin/env node", { mode: 0o755 });
        expect(yield* fs.readFileString(at("toy"))).toBe("#!/usr/bin/env node");
      }),
    );

    it.effect("a write fails in no directory, below a file and over a directory", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        expect(yield* reasonOf(fs.writeFileString(at("gone/a.txt"), ""))).toBe("NotFound");
        expect(yield* reasonOf(fs.writeFileString(at("README.md/a.txt"), ""))).toBe("BadResource");
        expect(yield* reasonOf(fs.writeFileString(at("src"), ""))).toBe("BadResource");
        expect(yield* fs.exists(at("src/index.ts"))).toBe(true);
      }),
    );

    it.effect("makes a directory in one that is there", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        yield* fs.makeDirectory(at("docs"));
        expect(yield* fs.readDirectory(at("docs"))).toEqual([]);
      }),
    );

    it.effect("fails to make a directory in one that is not there, or in a file", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        expect(yield* reasonOf(fs.makeDirectory(at("gone/docs")))).toBe("NotFound");
        expect(yield* reasonOf(fs.makeDirectory(at("README.md/docs")))).toBe("BadResource");
      }),
    );

    it.effect("fails to make a directory where something is, which it leaves as it was", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        expect(yield* reasonOf(fs.makeDirectory(at("src")))).toBe("AlreadyExists");
        expect(yield* reasonOf(fs.makeDirectory(at("README.md")))).toBe("AlreadyExists");
        expect(yield* fs.exists(at("src/index.ts"))).toBe(true);
      }),
    );

    it.effect("makes every directory a path needs, keeping those there", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        const recursive = { recursive: true };
        yield* fs.makeDirectory(at("src/a/b"), recursive);
        yield* fs.makeDirectory(at("src"), recursive);
        expect((yield* fs.readDirectory(at("src"))).toSorted()).toEqual([
          "a",
          "index.ts",
          "internal",
        ]);
        expect(yield* fs.exists(at("src/a/b"))).toBe(true);
      }),
    );

    it.effect("fails to make every directory a path needs where one of them is a file", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        const recursive = { recursive: true };
        const over = fs.makeDirectory(at("README.md"), recursive);
        expect(yield* reasonOf(over)).toBe("AlreadyExists");
        const below = fs.makeDirectory(at("README.md/a/b"), recursive);
        expect(yield* reasonOf(below)).toBe("BadResource");
      }),
    );

    it.effect("a directory stays when what it held is removed", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        yield* fs.remove(at("src/internal/text.ts"));
        expect(yield* fs.exists(at("src/internal/text.ts"))).toBe(false);
        expect(yield* fs.readDirectory(at("src/internal"))).toEqual([]);
      }),
    );

    it.effect("removes an empty directory", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        yield* fs.remove(at("empty"));
        expect(yield* fs.exists(at("empty"))).toBe(false);
      }),
    );

    it.effect("removes a directory that holds something, and all in it, when recursive", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        yield* fs.remove(at("src"), { recursive: true });
        expect(yield* fs.exists(at("src"))).toBe(false);
      }),
    );

    it.effect(
      "fails to remove a directory that holds something, forced or not, unless recursive",
      () =>
        Effect.gen(function* () {
          const { fs, at } = yield* folder;
          expect(yield* reasonOf(fs.remove(at("src")))).toBe("DirectoryNotEmpty");
          expect(yield* reasonOf(fs.remove(at("src"), { force: true }))).toBe("DirectoryNotEmpty");
          expect(yield* fs.exists(at("src/index.ts"))).toBe(true);
        }),
    );

    it.effect("fails to remove what isn't there", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        expect(yield* reasonOf(fs.remove(at("gone")))).toBe("NotFound");
        expect(yield* reasonOf(fs.remove(at("gone"), { recursive: true }))).toBe("NotFound");
      }),
    );

    it.effect("a forced removal of what isn't there does nothing", () =>
      Effect.gen(function* () {
        const { fs, at, root } = yield* folder;
        yield* fs.remove(at("gone"), { force: true });
        yield* fs.remove(at("gone/deeper"), { force: true, recursive: true });
        yield* fs.remove(at("gone/../README.md"), { force: true });
        expect((yield* fs.readDirectory(root)).toSorted()).toEqual(["README.md", "empty", "src"]);
      }),
    );

    it.effect("a forced removal still fails below a file", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        const below = fs.remove(at("README.md/deeper"), { force: true, recursive: true });
        expect(yield* reasonOf(below)).toBe("BadResource");
      }),
    );

    it.effect("makes temporary directories, each its own, named with the prefix", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        const options = { directory: at("empty"), prefix: "toy-" };
        const made = [yield* fs.makeTempDirectory(options), yield* fs.makeTempDirectory(options)];
        const names = made.map((path) => path.slice(at("empty/").length));
        expect(new Set(names).size).toBe(2);
        expect(names.every((made) => made.startsWith("toy-") && made.length > 4)).toBe(true);
        expect((yield* fs.readDirectory(at("empty"))).toSorted()).toEqual(names.toSorted());
      }),
    );

    it.effect("fails to make a temporary directory in one that isn't there", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        const gone = fs.makeTempDirectory({ directory: at("gone") });
        expect(yield* reasonOf(gone)).toBe("NotFound");
      }),
    );

    it.effect("a prefix with a folder in it puts a temporary directory in that folder", () =>
      Effect.gen(function* () {
        const { fs, root, at } = yield* folder;
        const made = yield* fs.makeTempDirectory({ directory: root, prefix: "empty/toy-" });
        expect(yield* fs.exists(made)).toBe(true);
        expect(yield* fs.readDirectory(at("empty"))).toEqual([made.slice(at("empty/").length)]);
        const gone = fs.makeTempDirectory({ directory: root, prefix: "gone/toy-" });
        expect(yield* reasonOf(gone)).toBe("NotFound");
      }),
    );

    it.effect.each(Object.entries(reads))("%s refuses a path with a NUL in it", ([method, read]) =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        // Effect's Node `FileSystem` gives the same refusal as a system error for these two.
        const lists = method === "readDirectory" || method === "readDirectoryEntries";
        for (const path of withNul) {
          expect(yield* read(fs, at(path))).toBe(lists ? "Unknown" : "BadArgument");
        }
      }),
    );

    it.effect("the refusal to list a path with a NUL in it names the path", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        const pathOrDescriptor = at("a\0b");
        const listed = yield* Effect.flip(fs.readDirectory(pathOrDescriptor));
        expect(listed.reason).toMatchObject({ _tag: "Unknown", pathOrDescriptor });
        const entries = yield* Effect.flip(fs.readDirectoryEntries(pathOrDescriptor));
        expect(entries.reason).toMatchObject({ _tag: "Unknown", pathOrDescriptor });
      }),
    );

    it.effect("won't say whether a path with a NUL in it exists", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        for (const path of withNul) {
          expect(yield* reasonOf(fs.exists(at(path)))).toBe("BadArgument");
        }
      }),
    );

    it.effect.each(Object.entries(changes))(
      "%s refuses a path with a NUL in it, and changes nothing",
      ([, change]) =>
        Effect.gen(function* () {
          const { fs, root, at } = yield* folder;
          const before = yield* fs.readDirectory(root, { recursive: true });
          for (const path of [...withNul, "new/a\0b"]) {
            expect(yield* reasonOf(change(fs, at(path)))).toBe("BadArgument");
          }
          const after = yield* fs.readDirectory(root, { recursive: true });
          expect(after.toSorted()).toEqual(before.toSorted());
          expect(yield* fs.readFileString(at("README.md"))).toBe("# Toy");
        }),
    );

    it.effect.each(["makeTempDirectory", "makeTempDirectoryScoped"] as const)(
      "%s refuses a directory or a prefix with a NUL in it, and makes nothing",
      (method) =>
        Effect.gen(function* () {
          const { fs, at } = yield* folder;
          const inOne = fs[method]({ directory: at("a\0b") });
          expect(yield* reasonOf(inOne)).toBe("BadArgument");
          const named = fs[method]({ directory: at("empty"), prefix: "a\0b" });
          expect(yield* reasonOf(named)).toBe("BadArgument");
          expect(yield* reasonOf(fs[method]({ prefix: "a\0b" }))).toBe("BadArgument");
          expect(yield* fs.readDirectory(at("empty"))).toEqual([]);
        }),
    );

    it.effect("makes a temporary directory where a `..` takes the NUL out of its path", () =>
      Effect.gen(function* () {
        const { fs, at } = yield* folder;
        yield* fs.makeTempDirectory({ directory: at("a\0b/../empty") });
        yield* fs.makeTempDirectory({ directory: at("empty"), prefix: "a\0b/../toy-" });
        expect(yield* fs.readDirectory(at("empty"))).toHaveLength(2);
      }),
    );

    it.effect("glob refuses a root or a name with a NUL in it", () =>
      Effect.gen(function* () {
        const { fs, root, at } = yield* folder;
        expect(yield* reasonOf(fs.glob("**/*", { root: at("a\0b") }))).toBe("Unknown");
        expect(yield* reasonOf(fs.glob("a\0b", { root }))).toBe("BadArgument");
      }),
    );

    it.effect("removes a scoped temporary directory, and all in it, when the scope closes", () =>
      Effect.gen(function* () {
        const { fs } = yield* folder;
        const made = yield* Effect.scoped(
          Effect.gen(function* () {
            const directory = yield* fs.makeTempDirectoryScoped();
            yield* fs.writeFileString(`${directory}/a.txt`, "a");
            expect(yield* fs.exists(`${directory}/a.txt`)).toBe(true);
            return directory;
          }),
        );
        expect(yield* fs.exists(made)).toBe(false);
      }),
    );
  });
}

const files = TestFileSystem.layer({
  files: { "/repo/README.md": "# Toy", "/repo/src/index.ts": "export {}" },
});

layer(files, { buildPerTest: true })("what only TestFileSystem has", (it) => {
  it.effect("holds the files it is given, and the directories they are in", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      expect(yield* fs.readFileString("/repo/src/index.ts")).toBe("export {}");
      expect(yield* fs.readDirectory("/", { recursive: true })).toEqual([
        "repo",
        "repo/README.md",
        "repo/src",
        "repo/src/index.ts",
      ]);
    }),
  );

  /** The error a use of the disk stops the test with. */
  const defectOf = <A>(use: Effect.Effect<A, PlatformError.PlatformError, Scope.Scope>) =>
    Effect.scoped(use).pipe(
      Effect.as("no defect"),
      Effect.catchDefect((defect) => Effect.succeed(String(defect))),
    );

  const file = "/repo/README.md";
  const unsupported: Readonly<
    Record<
      string,
      (
        fs: FileSystem.FileSystem,
      ) => Effect.Effect<unknown, PlatformError.PlatformError, Scope.Scope>
    >
  > = {
    chmod: (fs) => fs.chmod(file, 0o755),
    chown: (fs) => fs.chown(file, 1, 1),
    copy: (fs) => fs.copy(file, "/repo/copy"),
    copyFile: (fs) => fs.copyFile(file, "/repo/copy"),
    link: (fs) => fs.link(file, "/repo/link"),
    makeTempFile: (fs) => fs.makeTempFile(),
    makeTempFileScoped: (fs) => fs.makeTempFileScoped(),
    open: (fs) => fs.open(file),
    rename: (fs) => fs.rename(file, "/repo/moved"),
    sink: (fs) => Stream.run(Stream.empty, fs.sink(file)),
    stream: (fs) => Stream.runDrain(fs.stream(file)),
    symlink: (fs) => fs.symlink(file, "/repo/link"),
    truncate: (fs) => fs.truncate(file),
    utimes: (fs) => fs.utimes(file, 0, 0),
    watch: (fs) => Stream.runDrain(fs.watch(file)),
  };

  it.effect.each(Object.entries(unsupported))("%s stops the test, naming itself", ([method, use]) =>
    Effect.gen(function* () {
      expect(yield* defectOf(use(yield* FileSystem.FileSystem))).toMatch(
        new RegExp(`\\b${method}$`),
      );
    }),
  );

  it.effect("a write with a flag that isn't `w` stops the test, naming the flag", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      expect(yield* defectOf(fs.writeFileString(file, "", { flag: "a" }))).toContain("writeFile");
      expect(yield* defectOf(fs.writeFileString(file, "", { flag: "a" }))).toContain('"a"');
      expect(yield* fs.readFileString(file)).toBe("# Toy");
    }),
  );

  it.effect("a write takes the flag `w`, the one it has without any", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      yield* fs.writeFileString(file, "# New", { flag: "w" });
      expect(yield* fs.readFileString(file)).toBe("# New");
    }),
  );

  it.effect("a relative path stops the test, since there is no folder to start from", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      expect(yield* defectOf(fs.readFileString("README.md"))).toContain('"README.md"');
    }),
  );

  it.effect("a file given a path with a NUL in it stops the test", () =>
    Effect.gen(function* () {
      const disk = Layer.build(TestFileSystem.layer({ files: { "/repo/a\0b.md": "" } }));
      expect(yield* defectOf(disk)).toContain("PlatformError");
    }),
  );

  it.effect("a temporary directory refused for its prefix leaves no folder for them", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      expect(yield* reasonOf(fs.makeTempDirectory({ prefix: "a\0b" }))).toBe("BadArgument");
      expect(yield* fs.exists("/tmp")).toBe(false);
      yield* fs.makeTempDirectory({ prefix: "toy-" });
      expect(yield* fs.exists("/tmp")).toBe(true);
    }),
  );

  it.effect("the next use of a path fails with the reason given, once", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      yield* TestFileSystem.failNext({ path: file, reason: "PermissionDenied" });
      expect(yield* fs.readFileString("/repo/src/index.ts")).toBe("export {}");
      expect(yield* reasonOf(fs.writeFileString(file, "# New"))).toBe("PermissionDenied");
      expect(yield* fs.readFileString(file)).toBe("# Toy");
    }),
  );

  it.effect.each([
    { names: "its path", failure: {}, pathOrDescriptor: file },
    { names: "no path, when told to", failure: { namesPath: false }, pathOrDescriptor: undefined },
  ] as const)(
    "the error a path is set to fail with names $names",
    ({ failure, pathOrDescriptor }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        yield* TestFileSystem.failNext({ path: file, reason: "Unknown", ...failure });
        const { reason } = yield* Effect.flip(fs.readFileString(file));
        expect(reason).toMatchObject({ _tag: "Unknown", method: "readFile", pathOrDescriptor });
      }),
  );

  it.effect("a path is set to fail as a rejected argument, by the method that uses it", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      yield* TestFileSystem.failNext({ path: file, reason: "BadArgument" });
      const { reason } = yield* Effect.flip(fs.writeFileString(file, "# New"));
      expect(reason).toBeInstanceOf(PlatformError.BadArgument);
      expect(reason.method).toBe("writeFile");
    }),
  );

  it.effect("a path with a NUL in it fails as it is set to, and then as Node refuses it", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = "/repo/a\0b.md";
      yield* TestFileSystem.failNext({ path, reason: "PermissionDenied" });
      expect(yield* reasonOf(fs.exists(path))).toBe("PermissionDenied");
      expect(yield* reasonOf(fs.exists(path))).toBe("BadArgument");
    }),
  );

  it.effect.each([
    { method: "readFile", other: "writeFile" },
    { method: "writeFile", other: "readFile" },
  ] as const)(
    "only the next $method of a path fails, not a $other before it",
    ({ method, other }) =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const uses = {
          readFile: Effect.asVoid(fs.readFileString(file)),
          writeFile: fs.writeFileString(file, "# New"),
        };
        yield* TestFileSystem.failNext({ path: file, reason: "PermissionDenied", method });
        yield* uses[other];
        expect(yield* fs.exists(file)).toBe(true);
        expect(yield* reasonOf(uses[method])).toBe("PermissionDenied");
        yield* uses[method];
      }),
  );

  const draft = Draft.layerFileSystem.pipe(Layer.provideMerge(Layer.merge(files, Path.layer)));
  it.layer(draft, { buildPerTest: true })("under the Draft's disk layer", (it) => {
    it.effect("holds what the Draft commits, and gives the Draft what is written to it", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const held = yield* Draft.Draft;
        yield* fs.writeFileString("/repo/notes.md", "- direct");
        expect(yield* held.readFileString("/repo/notes.md")).toBe("- direct");
        yield* held.writeFileString("/repo/docs/new.md", "- held");
        expect(yield* fs.exists("/repo/docs/new.md")).toBe(false);
        yield* held.commit;
        expect(yield* fs.readFileString("/repo/docs/new.md")).toBe("- held");
      }).pipe(Effect.provideService(DryRun.DryRun, false)),
    );

    it.effect("fails a commit the disk refuses", () =>
      Effect.gen(function* () {
        const held = yield* Draft.Draft;
        yield* held.writeFileString(file, "# New");
        yield* TestFileSystem.failNext({ path: file, reason: "PermissionDenied" });
        expect(yield* Effect.flip(held.commit)).toMatchObject({
          reason: { _tag: "PermissionDenied" },
        });
        expect(yield* held.readFileString(file)).toBe("# Toy");
      }).pipe(Effect.provideService(DryRun.DryRun, false)),
    );
  });
});
