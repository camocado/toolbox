import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Stdio from "effect/Stdio";
import * as ChildProcess from "effect/process/ChildProcess";
import * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Git from "@camocado/clikit/repo/Git";
import * as TestFileSystem from "@camocado/clikit/testing/TestFileSystem";
import * as TestGit from "@camocado/clikit/testing/TestGit";

/**
 * One suite over git in a temporary folder and over `TestGit`, for all a
 * `.gitignore` can show, so the fake can't drift from git. What only git knows,
 * such as what it tracks, is after it, and then what only the fake has.
 */

/** Runs git in `dir`, as a person would have before the CLI, with none of their config. */
const git = Effect.fnUntraced(function* (dir: string, ...args: ReadonlyArray<string>) {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  return yield* spawner.exitCode(
    ChildProcess.make("git", ["-c", "user.name=a", "-c", "user.email=a@b.dev", ...args], {
      cwd: dir,
      env: { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" },
      extendEnv: true,
    }),
  );
});

/** A temporary folder holding `files`, each text by its path from it. */
const folderOf = Effect.fnUntraced(function* (files: Readonly<Record<string, string>>) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "clikit-git-" });
  const at = (file: string) => path.join(root, file);
  for (const [file, text] of Object.entries(files)) {
    yield* fs.makeDirectory(path.dirname(at(file)), { recursive: true });
    yield* fs.writeFileString(at(file), text);
  }
  return { fs, root, at };
});

/** `folderOf`, as a git repository with nothing added. */
const repositoryOf = Effect.fnUntraced(function* (files: Readonly<Record<string, string>>) {
  const folder = yield* folderOf(files);
  yield* git(folder.root, "init", "--quiet", "--initial-branch=main");
  return folder;
});

/** The files `gitLayer` lists from `root`. */
const filesFrom =
  <R>(gitLayer: Layer.Layer<Git.Git, never, R>) =>
  (root: string) =>
    Effect.flatMap(Git.Git, ({ files }) => files).pipe(
      Effect.provide(gitLayer.pipe(Layer.provide(Layer.succeed(CliKit.Root, root)))),
    );

/** The `Git` of `gitLayer` at `root`, there until the test ends. */
const builtFrom =
  <R>(gitLayer: Layer.Layer<Git.Git, never, R>) =>
  (root: string) =>
    gitLayer.pipe(
      Layer.provide(Layer.succeed(CliKit.Root, root)),
      Layer.fresh,
      Layer.build,
      Effect.map(Context.get(Git.Git)),
    );

/** Node's services, with what git prints on stderr dropped. */
const node = Layer.merge(NodeServices.layer, Stdio.layerTest({}));

const kinds = [
  {
    name: "Git",
    disk: node,
    folder: repositoryOf,
    filesIn: filesFrom(Git.layer),
    gitAt: builtFrom(Git.layer),
  },
  {
    name: "TestGit",
    disk: Layer.provideMerge(TestFileSystem.layer({ files: {} }), node),
    folder: folderOf,
    filesIn: filesFrom(TestGit.layer),
    gitAt: builtFrom(TestGit.layer),
  },
];

for (const { name, disk, folder, filesIn, gitAt } of kinds) {
  layer(Draft.layerFileSystem.pipe(Layer.provideMerge(disk)), { buildPerTest: true })(
    name,
    (it) => {
      it.effect("lists each file from the root, at any depth, and nothing of git's own", () =>
        Effect.gen(function* () {
          const { root } = yield* folder({ ".env": "", "a/b/c.ts": "", ".git/own.json": "" });
          expect(yield* filesIn(root)).toEqual([".env", "a/b/c.ts"]);
        }),
      );

      it.effect("leaves out what the root's .gitignore names, less its exceptions", () =>
        Effect.gen(function* () {
          const { root } = yield* folder({
            ".gitignore": "dist/\n*.log\n!keep.log\n/only-here.ts\n",
            "a.log": "",
            "dist/a.ts": "",
            "keep.log": "",
            "only-here.ts": "",
            "packages/a/dist/a.ts": "",
            "packages/a/only-here.ts": "",
          });
          expect(yield* filesIn(root)).toEqual([
            ".gitignore",
            "keep.log",
            "packages/a/only-here.ts",
          ]);
        }),
      );

      it.effect("holds a nested .gitignore to its own folder, where it wins over the root's", () =>
        Effect.gen(function* () {
          const { root } = yield* folder({
            ".gitignore": "*.log\n",
            "draft.md": "",
            "docs/.gitignore": "draft.md\n!kept.log\n/top.md\n",
            "docs/draft.md": "",
            "docs/kept.log": "",
            "docs/deep/draft.md": "",
            "docs/deep/other.log": "",
            "docs/deep/top.md": "",
            "docs/top.md": "",
            "kept.log": "",
          });
          expect(yield* filesIn(root)).toEqual([
            ".gitignore",
            "docs/.gitignore",
            "docs/deep/top.md",
            "docs/kept.log",
            "draft.md",
          ]);
        }),
      );

      it.effect("reads no .gitignore in a folder that is ignored", () =>
        Effect.gen(function* () {
          const { root } = yield* folder({
            ".gitignore": "_tmp/\n",
            "_tmp/.gitignore": "!draft.md\n",
            "_tmp/draft.md": "",
          });
          expect(yield* filesIn(root)).toEqual([".gitignore"]);
        }),
      );

      it.effect("gives a name that isn't ASCII as it is, sorted by code point", () =>
        Effect.gen(function* () {
          const { root } = yield* folder({
            "😀.md": "",
            "ｆ.md": "",
            "é.md": "",
            "z.md": "",
            "B.md": "",
          });
          expect(yield* filesIn(root)).toEqual(["B.md", "z.md", "é.md", "ｆ.md", "😀.md"]);
        }),
      );

      it.effect("lists nothing in a node_modules, though none is ignored", () =>
        Effect.gen(function* () {
          const { root } = yield* folder({
            "a.ts": "",
            "node_modules/x/index.js": "",
            "packages/a/node_modules/y/index.js": "",
          });
          expect(yield* filesIn(root)).toEqual(["a.ts"]);
        }),
      );

      it.effect("leaves out a file the run has removed", () =>
        Effect.gen(function* () {
          const { root, at } = yield* folder({ "kept.md": "", "removed.md": "" });
          yield* (yield* Draft.Draft).remove(at("removed.md"));
          expect(yield* filesIn(root)).toEqual(["kept.md"]);
        }),
      );

      it.effect("goes by the Draft it is asked with, not one there when it was built", () =>
        Effect.gen(function* () {
          const { root, at } = yield* folder({ "kept.md": "", "removed.md": "" });
          const { files } = yield* gitAt(root);
          const drafts = yield* Draft.layerFileSystem.pipe(Layer.fresh, Layer.build);
          yield* Context.get(drafts, Draft.Draft).remove(at("removed.md"));
          expect(yield* files.pipe(Effect.provideContext(drafts))).toEqual(["kept.md"]);
        }),
      );

      it.effect("lists a file the run has made once the Draft is committed, and not before", () =>
        Effect.gen(function* () {
          const { root, at } = yield* folder({ "a.md": "" });
          const draft = yield* Draft.Draft;
          yield* draft.writeFileString(at("b.md"), "");
          expect(yield* filesIn(root)).toEqual(["a.md"]);
          yield* draft.commit.pipe(Effect.provideService(DryRun.DryRun, false));
          expect(yield* filesIn(root)).toEqual(["a.md", "b.md"]);
        }),
      );
    },
  );
}

layer(Draft.layerFileSystem.pipe(Layer.provideMerge(node)), { buildPerTest: true })(
  "Git, over what git tracks",
  (it) => {
    const filesIn = filesFrom(Git.layer);

    it.effect("lists a tracked file, though a .gitignore names it", () =>
      Effect.gen(function* () {
        const { root } = yield* repositoryOf({ ".gitignore": "*.log\n", "a.log": "", "b.log": "" });
        yield* git(root, "add", "--force", "a.log");
        expect(yield* filesIn(root)).toEqual([".gitignore", "a.log"]);
      }),
    );

    it.effect("leaves out a tracked file deleted since", () =>
      Effect.gen(function* () {
        const { fs, root, at } = yield* repositoryOf({ "deleted.md": "", "kept.md": "" });
        yield* git(root, "add", ".");
        yield* fs.remove(at("deleted.md"));
        expect(yield* filesIn(root)).toEqual(["kept.md"]);
      }),
    );

    it.effect("lists a file in a merge conflict once", () =>
      Effect.gen(function* () {
        const { fs, root, at } = yield* repositoryOf({ "a.md": "base\n" });
        const commit = (text: string) =>
          Effect.andThen(
            fs.writeFileString(at("a.md"), `${text}\n`),
            git(root, "commit", "-qam", text),
          );
        yield* git(root, "add", ".");
        yield* commit("base, changed");
        yield* git(root, "checkout", "-qb", "theirs");
        yield* commit("theirs");
        yield* git(root, "checkout", "-q", "main");
        yield* commit("ours");
        // Exits with 1: the two sides changed the same line.
        expect(yield* git(root, "merge", "-q", "theirs")).toBe(1);
        expect(yield* filesIn(root)).toEqual(["a.md"]);
      }),
    );

    it.effect("lists a repository inside it as a folder, whether or not it is tracked", () =>
      Effect.gen(function* () {
        const { root, at } = yield* repositoryOf({
          "a.ts": "",
          "tracked.ts/b.ts": "",
          "untracked/c.ts": "",
        });
        for (const inner of ["tracked.ts", "untracked"]) {
          yield* git(at(inner), "init", "--quiet");
          yield* git(at(inner), "add", ".");
          yield* git(at(inner), "commit", "-qm", "first");
        }
        // As `git submodule add` does, less the clone.
        yield* git(root, "add", "tracked.ts");
        expect(yield* filesIn(root)).toEqual(["a.ts", "tracked.ts/", "untracked/"]);
      }),
    );

    it.effect("in a folder of a git repository, lists what that folder holds, from it", () =>
      Effect.gen(function* () {
        const { root, at } = yield* repositoryOf({
          ".gitignore": "*.log\n",
          "outside.ts": "",
          "app/a.log": "",
          "app/src/a.ts": "",
        });
        yield* git(root, "add", ".");
        expect(yield* filesIn(at("app"))).toEqual(["src/a.ts"]);
      }),
    );

    it.effect("fails outside a git repository, naming the command", () =>
      Effect.gen(function* () {
        const { root } = yield* folderOf({ "a.ts": "" });
        const error = yield* Effect.flip(filesIn(root));
        expect(error).toMatchObject({ _tag: "ProcessExited", command: "git ls-files" });
      }),
    );
  },
);

layer(node)("TestGit, on its own", (it) => {
  /** A Repo in memory of `files`, by path from `/repo`. */
  const inMemory = (files: Readonly<Record<string, string>>) =>
    Layer.merge(TestGit.layer, Layer.fresh(Draft.layerFileSystem)).pipe(
      Layer.provideMerge(
        TestFileSystem.layer({
          files: Object.fromEntries(
            Object.entries(files).map(([file, text]) => [`/repo/${file}`, text]),
          ),
        }),
      ),
      Layer.provide(Layer.succeed(CliKit.Root, "/repo")),
    );
  const filesOf = Effect.flatMap(Git.Git, ({ files }) => files);

  it.effect("stops at a git repository inside the Repo, naming its folder", () =>
    Effect.gen(function* () {
      const files = { "a.ts": "", "vendor/b/.git/HEAD": "", "vendor/b/b.ts": "" };
      const defect = yield* filesOf.pipe(
        Effect.provide(inMemory(files)),
        Effect.catchDefect((cause) => Effect.succeed(String(cause))),
      );
      expect(defect).toContain('a git repository inside the Repo, "vendor/b"');
    }),
  );

  it.layer(inMemory({ "outer.ts": "" }))("in a block that has one already", (it) => {
    it.effect("reads the files it is given", () =>
      Effect.gen(function* () {
        const inner = filesOf.pipe(Effect.provide(inMemory({ "inner.ts": "" })));
        expect({ outer: yield* filesOf, inner: yield* inner }).toEqual({
          outer: ["outer.ts"],
          inner: ["inner.ts"],
        });
      }),
    );
  });
});
