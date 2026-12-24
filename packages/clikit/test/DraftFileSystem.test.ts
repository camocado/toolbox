import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Ref from "effect/Ref";

/**
 * The disk Draft over a real temporary folder: what reaches the disk, and
 * when, seen through `FileSystem` beside the Draft. What a run's reads and its
 * Result show is the same over any disk, and is tested over the in-memory one in
 * `Draft.test.ts`.
 */

/**
 * A temporary folder holding a README, a stale file and a small template,
 * removed when the test's scope closes; `at` gives a path inside it.
 */
const folder = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "clikit-draft-" });
  const at = (relative: string) => path.join(root, relative);
  yield* fs.makeDirectory(at("templates/basic/src"), { recursive: true });
  yield* fs.writeFileString(at("README.md"), "# Toy");
  yield* fs.writeFileString(at("old.txt"), "stale");
  yield* fs.writeFileString(at("templates/basic/package.json"), "{}");
  yield* fs.writeFileString(at("templates/basic/src/index.ts"), "export {}");
  return { root, at };
});

/** The file's text on the disk, or `undefined` for nothing there. */
const onDisk = Effect.fnUntraced(function* (path: string) {
  const fs = yield* FileSystem.FileSystem;
  return (yield* fs.exists(path)) ? yield* fs.readFileString(path) : undefined;
});

const commit = (dryRun: boolean) =>
  Effect.flatMap(Draft.Draft, (draft) => draft.commit).pipe(
    Effect.provideService(DryRun.DryRun, dryRun),
  );

layer(NodeServices.layer)((it) => {
  it.layer(Draft.layerFileSystem, { buildPerTest: true })("the disk Draft", (it) => {
    it.effect("holds writes and removes off the disk until commit", () =>
      Effect.gen(function* () {
        const { at } = yield* folder;
        const draft = yield* Draft.Draft;
        yield* draft.writeFileString(at("widget/package.json"), "{}");
        yield* draft.writeFileString(at("docs/notes.md"), "- widget");
        yield* draft.writeFileString(at("README.md"), "# Toy, with a widget");
        yield* draft.remove(at("old.txt"));
        expect(yield* onDisk(at("widget/package.json"))).toBeUndefined();
        expect(yield* onDisk(at("docs/notes.md"))).toBeUndefined();
        expect(yield* onDisk(at("README.md"))).toBe("# Toy");
        expect(yield* onDisk(at("old.txt"))).toBe("stale");
      }),
    );

    it.effect("puts them on the disk at commit, the last change to a path winning", () =>
      Effect.gen(function* () {
        const { at } = yield* folder;
        const draft = yield* Draft.Draft;
        yield* draft.writeFileString(at("widget/package.json"), "{}");
        yield* draft.writeFileString(at("widget/src/index.ts"), "export {}");
        yield* draft.writeFileString(at("widget/package.json"), '{ "name": "widget" }');
        yield* draft.writeFileString(at("README.md"), "# Changed");
        yield* draft.remove(at("old.txt"));
        yield* draft.remove(at("widget/src"));
        yield* commit(false);
        expect(yield* onDisk(at("widget/package.json"))).toBe('{ "name": "widget" }');
        expect(yield* onDisk(at("README.md"))).toBe("# Changed");
        expect(yield* onDisk(at("old.txt"))).toBeUndefined();
        expect(yield* onDisk(at("widget/src/index.ts"))).toBeUndefined();
      }),
    );

    it.effect.each([
      { path: "through a file", file: "README.md/a.md" },
      { path: "with a NUL in it", file: "a\0b.md" },
      { path: "with a name too long for the disk", file: `${"a".repeat(300)}.md` },
    ])("nothing exists at a path nothing can be at: $path", ({ file }) =>
      Effect.gen(function* () {
        const { root } = yield* folder;
        const draft = yield* Draft.Draft;
        expect(yield* draft.exists(`${root}/${file}`)).toBe(false);
      }),
    );

    it.effect("a write through a file fails at once, and is not held", () =>
      Effect.gen(function* () {
        const { at } = yield* folder;
        const draft = yield* Draft.Draft;
        const error = yield* Effect.flip(draft.writeFileString(at("README.md/a.md"), "a"));
        expect(error.reason._tag).toBe("BadResource");
        expect(yield* draft.changes).toEqual([]);
      }),
    );

    it.effect("runs the after-commit actions in order, once the disk has the changes", () =>
      Effect.gen(function* () {
        const { at } = yield* folder;
        const draft = yield* Draft.Draft;
        const ran = yield* Ref.make<ReadonlyArray<string>>([]);
        yield* draft.writeFileString(at("widget/package.json"), '{ "name": "widget" }');
        // Each action records what it finds on the disk when it runs.
        const record = (label: string) =>
          Effect.flatMap(onDisk(at("widget/package.json")), (manifest) =>
            Ref.update(ran, (labels) => [...labels, `${label}: ${manifest}`]),
          ).pipe(Effect.orDie);
        yield* draft.afterCommitAction("install", record("install"));
        yield* draft.afterCommitAction("format", record("format"));
        yield* commit(false);
        expect(yield* Ref.get(ran)).toEqual([
          'install: { "name": "widget" }',
          'format: { "name": "widget" }',
        ]);
      }),
    );

    it.effect(
      "reports a write over a file on the disk as an update, and a new one as a create",
      () =>
        Effect.gen(function* () {
          const { at } = yield* folder;
          const draft = yield* Draft.Draft;
          yield* draft.writeFileString(at("README.md"), "# Changed");
          yield* draft.writeFileString(at("widget/package.json"), "{}");
          expect((yield* commit(true)).changes).toEqual([
            { _tag: "Update", path: at("README.md") },
            { _tag: "Create", path: at("widget/package.json") },
          ]);
        }),
    );

    it.effect("removes a symlink, one that leads nowhere included, and not what it leads to", () =>
      Effect.gen(function* () {
        const { at } = yield* folder;
        const fs = yield* FileSystem.FileSystem;
        yield* fs.symlink(at("templates"), at("link"));
        yield* fs.symlink(at("gone"), at("broken"));
        const draft = yield* Draft.Draft;
        yield* draft.remove(at("link"));
        yield* draft.remove(at("broken"));
        yield* draft.remove(at("gone"));
        expect((yield* commit(false)).changes).toEqual([
          { _tag: "Remove", path: at("link") },
          { _tag: "Remove", path: at("broken") },
        ]);
        expect(yield* fs.readDirectory(at(""))).not.toContain("link");
        expect(yield* fs.readDirectory(at(""))).not.toContain("broken");
        expect(yield* onDisk(at("templates/basic/package.json"))).toBe("{}");
      }),
    );

    it.effect("lists a folder as the disk holds it, with the run's held changes over it", () =>
      Effect.gen(function* () {
        const { at, root } = yield* folder;
        const draft = yield* Draft.Draft;
        yield* draft.writeFileString(at("widget/package.json"), "{}");
        yield* draft.remove(at("old.txt"));
        expect(yield* draft.readDirectory(root)).toEqual(["README.md", "templates", "widget"]);
      }),
    );

    /**
     * Holds writes into new folders and one that was there, and an after-commit
     * action that records itself in `ran`; then something else puts a file
     * where the last write needs a directory, so the commit fails partway.
     */
    const blockedCommit = Effect.gen(function* () {
      const { at } = yield* folder;
      const fs = yield* FileSystem.FileSystem;
      const draft = yield* Draft.Draft;
      const ran = yield* Ref.make(false);
      yield* draft.writeFileString(at("packages/widget/package.json"), "{}");
      yield* draft.writeFileString(at("packages/widget/src/index.ts"), "export {}");
      yield* draft.writeFileString(at("templates/basic/new.txt"), "new");
      yield* draft.writeFileString(at("templates/other/package.json"), "{}");
      yield* draft.writeFileString(at("blocked/notes.md"), "- widget");
      yield* draft.afterCommitAction("install", Ref.set(ran, true));
      yield* fs.writeFileString(at("blocked"), "in the way");
      const error = yield* Effect.flip(commit(false));
      return { at, error, ran: yield* Ref.get(ran) };
    });

    it.effect("a commit that fails partway removes only the directories its writes made", () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const { at, error } = yield* blockedCommit;
        expect(error).toMatchObject({ _tag: "PlatformError" });
        expect(yield* fs.exists(at("packages"))).toBe(false);
        expect(yield* fs.exists(at("templates/other"))).toBe(false);
        // A folder that was there keeps what it had, and what was written into it.
        expect(yield* onDisk(at("templates/basic/package.json"))).toBe("{}");
        expect(yield* onDisk(at("templates/basic/new.txt"))).toBe("new");
        expect(yield* onDisk(at("blocked"))).toBe("in the way");
      }),
    );

    it.effect("a commit that fails partway runs no after-commit action", () =>
      Effect.gen(function* () {
        expect((yield* blockedCommit).ran).toBe(false);
      }),
    );

    it.effect("makes a new script executable, and no other file", () =>
      Effect.gen(function* () {
        const { at } = yield* folder;
        const fs = yield* FileSystem.FileSystem;
        const draft = yield* Draft.Draft;
        yield* draft.writeFileString(at("bin/toy"), "#!/usr/bin/env node\n");
        yield* draft.writeFileString(at("notes.md"), "# Toy");
        yield* commit(false);
        yield* fs.writeFileString(at("plain.md"), "");
        const mode = (file: string) => Effect.map(fs.stat(at(file)), (stat) => stat.mode & 0o777);
        expect((yield* mode("bin/toy")) & 0o100).toBe(0o100);
        // As any new file there, by the process's umask.
        expect(yield* mode("notes.md")).toBe(yield* mode("plain.md"));
      }),
    );

    it.effect("under a dry run leaves the disk as it was", () =>
      Effect.gen(function* () {
        const { at, root } = yield* folder;
        const fs = yield* FileSystem.FileSystem;
        const draft = yield* Draft.Draft;
        const before = yield* fs.readDirectory(root, { recursive: true });
        yield* draft.writeFileString(at("widget/package.json"), "{}");
        yield* draft.writeFileString(at("README.md"), "# Changed");
        yield* draft.remove(at("old.txt"));
        yield* commit(true);
        expect((yield* fs.readDirectory(root, { recursive: true })).toSorted()).toEqual(
          before.toSorted(),
        );
        expect(yield* onDisk(at("README.md"))).toBe("# Toy");
      }),
    );
  });
});
