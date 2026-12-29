import * as NodePath from "@effect/platform-node/NodePath";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import type * as PlatformError from "effect/PlatformError";
import * as Ref from "effect/Ref";
import * as Runtime from "effect/Runtime";
import * as Schema from "effect/Schema";
import * as CliError from "effect/cli/CliError";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as TestDraft from "@camocado/clikit/testing/TestDraft";
import * as Output from "@camocado/clikit/Output";
import * as InMemory from "./utils/inMemory.ts";
import * as Toy from "./utils/toy.ts";

/**
 * The Draft through its public API: a small command run in-process, as a CLI
 * starts, over the in-memory layer, and the service itself for what a read sees.
 */

/** What the in-memory disk holds before each run. */
const disk = {
  [Toy.at("README.md")]: "# Toy",
  [Toy.at("old.txt")]: "stale",
  [Toy.at("templates/basic/package.json")]: "{}",
  [Toy.at("templates/basic/src/index.ts")]: "export {}",
};

/** What an after-commit action that fails fails with, and the exit code it asks for. */
class ToolBroke extends Schema.TaggedError<ToolBroke>()("ToolBroke", { tool: Schema.String }) {
  override readonly [Runtime.errorExitCode] = 7;
  override get [CliError.userMessage]() {
    return `${this.tool} broke`;
  }
}

/**
 * Makes each kind of change, some from what it read back, and queues two
 * after-commit actions, which record themselves in `ran`, and of which the one
 * named `broken` fails. `--no-install` leaves the install to the person.
 */
const scaffold = (ran: Ref.Ref<ReadonlyArray<string>>, broken?: string) =>
  Command.make(
    "scaffold",
    {
      dryRun: DryRun.flag,
      install: Flag.Boolean("install").pipe(Flag.withDefault(true)),
    },
    ({ install }) =>
      Effect.gen(function* () {
        const draft = yield* Draft.Draft;
        const template = yield* draft.readFileString(Toy.at("templates/basic/package.json"));
        yield* draft.writeFileString(Toy.at("widget/package.json"), template);
        yield* draft.writeFileString(Toy.at("notes.md"), "- widget");
        const notes = yield* draft.readFileString(Toy.at("notes.md"));
        const readme = yield* draft.readFileString(Toy.at("README.md"));
        yield* draft.writeFileString(Toy.at("README.md"), `${readme}\n\n${notes}`);
        const manifest = yield* draft.readFileString(Toy.at("widget/package.json"));
        yield* draft.writeFileString(Toy.at("widget/package.json"), `${manifest}\n`);
        yield* draft.remove(Toy.at("old.txt"));
        const record = (label: string) =>
          Ref.update(ran, (labels) => [...labels, label]).pipe(
            Effect.andThen(
              label === broken ? Effect.fail(ToolBroke.make({ tool: label })) : Effect.void,
            ),
          );
        yield* draft.afterCommitAction("vp install", record("vp install"), {
          leaveToUser: !install,
        });
        yield* draft.afterCommitAction("vp fmt", record("vp fmt"));
        return yield* draft.commit;
      }).pipe(
        Output.command({
          result: Draft.Committed,
          text: Draft.outputText,
          advice: Draft.outputAdvice,
        }),
      ),
  ).pipe(DryRun.provide);

/**
 * Run `scaffold` on `args` over the Draft in context, as a CLI starts; how
 * it went, and what the after-commit actions recorded.
 */
const runScaffold = Effect.fnUntraced(function* (args: ReadonlyArray<string>, broken?: string) {
  const ran = yield* Ref.make<ReadonlyArray<string>>([]);
  const run = yield* Toy.run({
    command: scaffold(ran, broken),
    args,
    rootMarker: Toy.ROOT_MARKER,
  });
  return { ...run, ran: yield* Ref.get(ran) };
});

const draftLayer = TestDraft.layer({ files: disk });

layer(NodeServices.layer)((it) => {
  it.layer(draftLayer, { buildPerTest: true })("a command's Draft", (it) => {
    it.effect("reads back its own earlier writes before committing, and commits them", () =>
      Effect.gen(function* () {
        yield* runScaffold([]);
        expect(yield* Toy.contentsAt("README.md")).toBe("# Toy\n\n- widget");
        expect(yield* Toy.contentsAt("widget/package.json")).toBe("{}\n");
      }),
    );
  });

  /** The scaffold's changes, as its Result reports them. */
  const scaffoldChanges = [
    { _tag: "Create", path: Toy.at("widget/package.json") },
    { _tag: "Create", path: Toy.at("notes.md") },
    { _tag: "Update", path: Toy.at("README.md") },
    { _tag: "Remove", path: Toy.at("old.txt") },
  ];

  it.layer(draftLayer, { buildPerTest: true })("committing", (it) => {
    it.effect("reports its changes and the after-commit actions it ran, in order", () =>
      Effect.gen(function* () {
        const { stdout } = yield* runScaffold(["--json"]);
        expect(JSON.parse(stdout)).toEqual({
          dryRun: false,
          changes: scaffoldChanges,
          runs: ["vp install", "vp fmt"],
          userRuns: [],
        });
      }),
    );

    it.effect("runs the after-commit actions in order", () =>
      Effect.gen(function* () {
        expect((yield* runScaffold([])).ran).toEqual(["vp install", "vp fmt"]);
      }),
    );

    /** Writes, removes and writes again a new file and one on the disk. */
    const writeRemoveWrite = Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      yield* draft.writeFileString(Toy.at("a.txt"), "first");
      yield* draft.remove(Toy.at("a.txt"));
      yield* draft.writeFileString(Toy.at("a.txt"), "back");
      yield* draft.remove(Toy.at("README.md"));
      yield* draft.writeFileString(Toy.at("README.md"), "# Again");
      return yield* draft.commit.pipe(Effect.provideService(DryRun.DryRun, false));
    });

    it.effect("a later change to a file applies after an earlier one", () =>
      Effect.gen(function* () {
        yield* writeRemoveWrite;
        expect(yield* Toy.contentsAt("a.txt")).toBe("back");
        expect(yield* Toy.contentsAt("README.md")).toBe("# Again");
      }),
    );

    it.effect("reports each change on either side of a removal", () =>
      Effect.gen(function* () {
        expect((yield* writeRemoveWrite).changes).toEqual([
          { _tag: "Create", path: Toy.at("a.txt") },
          { _tag: "Remove", path: Toy.at("a.txt") },
          { _tag: "Create", path: Toy.at("a.txt") },
          { _tag: "Remove", path: Toy.at("README.md") },
          { _tag: "Update", path: Toy.at("README.md") },
        ]);
      }),
    );

    it.effect("a Draft with no changes still runs its after-commit actions", () =>
      Effect.gen(function* () {
        const draft = yield* Draft.Draft;
        const ran = yield* Ref.make(0);
        yield* draft.afterCommitAction(
          "vp install",
          Ref.update(ran, (n) => n + 1),
        );
        yield* draft.commit.pipe(Effect.provideService(DryRun.DryRun, false));
        expect(yield* Ref.get(ran)).toBe(1);
      }),
    );

    it.effect("holds nothing for a removal of what isn't there", () =>
      Effect.gen(function* () {
        const draft = yield* Draft.Draft;
        yield* draft.remove(Toy.at("missing.txt"));
        const committed = yield* draft.commit.pipe(Effect.provideService(DryRun.DryRun, true));
        expect(committed.changes).toEqual([]);
      }),
    );

    it.effect("holds nothing for a write that changes nothing", () =>
      Effect.gen(function* () {
        const draft = yield* Draft.Draft;
        yield* draft.writeFileString(Toy.at("README.md"), "# Toy");
        const committed = yield* draft.commit.pipe(Effect.provideService(DryRun.DryRun, true));
        expect(committed.changes).toEqual([]);
      }),
    );
  });

  describe.each([
    { run: "a real run", dryRun: false },
    { run: "a dry run", dryRun: true },
  ])("the changes it holds, in $run", ({ dryRun }) => {
    it.layer(Layer.merge(draftLayer, Layer.succeed(DryRun.DryRun, dryRun)), {
      buildPerTest: true,
    })((it) => {
      it.effect("are each file written, created or updated, in order", () =>
        Effect.gen(function* () {
          const draft = yield* Draft.Draft;
          yield* draft.writeFileString(Toy.at("notes.md"), "one");
          yield* draft.writeFileString(Toy.at("README.md"), "# Changed");
          expect(yield* draft.changes).toEqual([
            { _tag: "Create", path: Toy.at("notes.md") },
            { _tag: "Update", path: Toy.at("README.md") },
          ]);
        }),
      );

      it.effect("have a file written twice once, where it was first", () =>
        Effect.gen(function* () {
          const draft = yield* Draft.Draft;
          yield* draft.writeFileString(Toy.at("notes.md"), "one");
          yield* draft.writeFileString(Toy.at("other.md"), "other");
          yield* draft.writeFileString(Toy.at("notes.md"), "two");
          expect(yield* draft.changes).toEqual([
            { _tag: "Create", path: Toy.at("notes.md") },
            { _tag: "Create", path: Toy.at("other.md") },
          ]);
        }),
      );

      it.effect("have a removal", () =>
        Effect.gen(function* () {
          const draft = yield* Draft.Draft;
          yield* draft.remove(Toy.at("old.txt"));
          expect(yield* draft.changes).toEqual([{ _tag: "Remove", path: Toy.at("old.txt") }]);
        }),
      );

      it.effect("lose a file a write puts back as it was", () =>
        Effect.gen(function* () {
          const draft = yield* Draft.Draft;
          yield* draft.writeFileString(Toy.at("README.md"), "half");
          yield* draft.writeFileString(Toy.at("old.txt"), "fresh");
          yield* draft.writeFileString(Toy.at("README.md"), "# Toy");
          expect(yield* draft.changes).toEqual([{ _tag: "Update", path: Toy.at("old.txt") }]);
        }),
      );

      it.effect("are none after a commit", () =>
        Effect.gen(function* () {
          const draft = yield* Draft.Draft;
          yield* draft.writeFileString(Toy.at("notes.md"), "one");
          yield* draft.remove(Toy.at("old.txt"));
          yield* draft.commit;
          expect(yield* draft.changes).toEqual([]);
        }),
      );
    });
  });

  it.layer(draftLayer, { buildPerTest: true })("a dry run", (it) => {
    it.effect("runs no after-commit action", () =>
      Effect.gen(function* () {
        expect((yield* runScaffold(["--dry-run"])).ran).toEqual([]);
      }),
    );

    it.effect("changes no file", () =>
      Effect.gen(function* () {
        yield* runScaffold(["--dry-run"]);
        expect(yield* Toy.contentsAt("README.md")).toBe("# Toy");
        expect(yield* Toy.contentsAt("old.txt")).toBe("stale");
        expect(yield* Toy.contentsAt("notes.md")).toBeUndefined();
        expect(yield* Toy.contentsAt("widget/package.json")).toBeUndefined();
      }),
    );

    it.effect("reports what it would have done in a real run's shape", () =>
      Effect.gen(function* () {
        const { stdout } = yield* runScaffold(["--dry-run", "--json"]);
        expect(JSON.parse(stdout)).toEqual({
          dryRun: true,
          changes: scaffoldChanges,
          runs: ["vp install", "vp fmt"],
          userRuns: [],
        });
      }),
    );
  });

  it.layer(draftLayer, { buildPerTest: true })("a Draft's Result as text", (it) => {
    it.effect("lists what a dry run would change and run", () =>
      Effect.gen(function* () {
        const { stdout } = yield* runScaffold(["--dry-run"]);
        expect(stdout.split("\n")).toEqual([
          "[dry run] nothing written. Would:",
          "  create widget/package.json",
          "  create notes.md",
          "  update README.md",
          "  remove old.txt",
          "  run    vp install",
          "  run    vp fmt",
        ]);
      }),
    );

    it.effect("has a line per file a real run wrote or removed", () =>
      Effect.gen(function* () {
        const { stdout } = yield* runScaffold([]);
        expect(stdout.split("\n")).toEqual([
          "[created] widget/package.json",
          "[created] notes.md",
          "[updated] README.md",
          "[removed] old.txt",
        ]);
      }),
    );
  });

  it.layer(draftLayer, { buildPerTest: true })(
    "an after-commit action left for the person",
    (it) => {
      it.effect("is named in the Result as the person's to run", () =>
        Effect.gen(function* () {
          const { stdout } = yield* runScaffold(["--no-install", "--json"]);
          expect(JSON.parse(stdout)).toMatchObject({ runs: ["vp fmt"], userRuns: ["vp install"] });
        }),
      );

      it.effect("doesn't run", () =>
        Effect.gen(function* () {
          expect((yield* runScaffold(["--no-install"])).ran).toEqual(["vp fmt"]);
        }),
      );

      it.effect("is advised on stderr", () =>
        Effect.gen(function* () {
          expect((yield* runScaffold(["--no-install"])).stderr).toBe("[next] run vp install");
        }),
      );

      it.effect("is advised under a dry run too", () =>
        Effect.gen(function* () {
          const { stderr } = yield* runScaffold(["--no-install", "--dry-run"]);
          expect(stderr).toContain("vp install");
        }),
      );

      it.effect("isn't among what a dry run would run", () =>
        Effect.gen(function* () {
          const { stdout } = yield* runScaffold(["--no-install", "--dry-run"]);
          expect(stdout.split("\n")).not.toContain("  run    vp install");
        }),
      );
    },
  );

  it.layer(draftLayer, { buildPerTest: true })("an after-commit action that fails", (it) => {
    it.effect.each([{ extra: [] }, { extra: ["--json"] }])(
      "with $extra, says on stderr alone what was written and what is left to run",
      ({ extra }) =>
        Effect.gen(function* () {
          const { stderr, stdout } = yield* runScaffold(extra, "vp install");
          expect(stderr.trimStart().split("\n")).toEqual([
            "ERROR",
            "  vp install broke",
            "  These changes were already made:",
            "    created widget/package.json",
            "    created notes.md",
            "    updated README.md",
            "    removed old.txt",
            "  Left to run: vp install, then vp fmt",
          ]);
          expect(stdout).toBe("");
        }),
    );

    it.effect("keeps the changes, and stops the actions after it", () =>
      Effect.gen(function* () {
        const { ran } = yield* runScaffold([], "vp install");
        expect(ran).toEqual(["vp install"]);
        expect(yield* Toy.contentsAt("widget/package.json")).toBe("{}\n");
      }),
    );

    it.effect.each([
      { what: "itself, and none that ran", args: [], left: ["vp fmt"] },
      {
        what: "itself, after one left for the person",
        args: ["--no-install"],
        left: ["vp install", "vp fmt"],
      },
    ])("leaves to run $what", ({ args, left }) =>
      Effect.gen(function* () {
        const { exit } = yield* runScaffold(args, "vp fmt");
        expect(yield* Effect.flip(exit)).toMatchObject({
          _tag: "AfterCommitFailed",
          changes: scaffoldChanges,
          userRuns: left,
          cause: { _tag: "ToolBroke", tool: "vp fmt" },
        });
      }),
    );

    it.effect("ends the run with the exit code its own error has", () =>
      Effect.gen(function* () {
        expect((yield* runScaffold([], "vp fmt")).code).toBe(7);
      }),
    );

    it.effect("says nothing of changes when there were none", () =>
      Effect.gen(function* () {
        const draft = yield* Draft.Draft;
        yield* draft.afterCommitAction("vp fmt", Effect.fail(ToolBroke.make({ tool: "vp fmt" })));
        const error = yield* Effect.flip(draft.commit);
        // What broke, and what is left to run.
        expect(error.message.split("\n")).toHaveLength(2);
      }).pipe(Effect.provideService(DryRun.DryRun, false)),
    );
  });

  it.layer(draftLayer, { buildPerTest: true })("a read", (it) => {
    /** Writes three files into `widget/`, then removes the folder that holds one of them. */
    const widget = Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      yield* draft.writeFileString(Toy.at("widget/package.json"), "{}");
      yield* draft.writeFileString(Toy.at("widget/src/index.ts"), "export {}");
      yield* draft.writeFileString(Toy.at("widget/README.md"), "# Widget");
      yield* draft.remove(Toy.at("widget/src"));
      return draft;
    });

    it.effect("of a directory lists the run's writes, less its removals", () =>
      Effect.gen(function* () {
        const draft = yield* widget;
        expect(yield* draft.readDirectory(Toy.at("widget"))).toEqual(["README.md", "package.json"]);
      }),
    );

    it.effect("finds no file the run removed", () =>
      Effect.gen(function* () {
        const draft = yield* widget;
        expect(yield* draft.exists(Toy.at("widget/src/index.ts"))).toBe(false);
      }),
    );

    it.effect("finds a file on the disk the run left alone", () =>
      Effect.gen(function* () {
        const draft = yield* widget;
        expect(yield* draft.exists(Toy.at("templates/basic/src/index.ts"))).toBe(true);
      }),
    );

    it.effect.each([
      { path: "through a file", file: "README.md/a.md" },
      { path: "with a NUL in it", file: "a\0b.md" },
    ])("finds nothing at a path nothing can be at: $path", ({ file }) =>
      Effect.gen(function* () {
        const draft = yield* Draft.Draft;
        expect(yield* draft.exists(Toy.at(file))).toBe(false);
      }),
    );

    it.effect("of a file that isn't there fails as Effect's FileSystem does", () =>
      Effect.gen(function* () {
        const draft = yield* Draft.Draft;
        yield* draft.writeFileString(Toy.at("gone.txt"), "soon");
        yield* draft.remove(Toy.at("gone.txt"));
        const error = yield* Effect.flip(draft.readFileString(Toy.at("gone.txt")));
        expect(error.reason._tag).toBe("NotFound");
      }),
    );

    it.effect("a write that puts a file back is kept when the run removed it between", () =>
      Effect.gen(function* () {
        const draft = yield* Draft.Draft;
        yield* draft.writeFileString(Toy.at("README.md"), "half");
        yield* draft.remove(Toy.at("README.md"));
        yield* draft.writeFileString(Toy.at("README.md"), "# Toy");
        yield* draft.commit;
        expect(yield* Toy.contentsAt("README.md")).toBe("# Toy");
      }).pipe(Effect.provideService(DryRun.DryRun, false)),
    );

    it.effect("a file can take the place of a directory the run removed", () =>
      Effect.gen(function* () {
        const draft = yield* Draft.Draft;
        yield* draft.remove(Toy.at("templates"));
        yield* draft.writeFileString(Toy.at("templates"), "none");
        yield* draft.commit;
        expect(yield* Toy.contentsAt("templates")).toBe("none");
      }).pipe(Effect.provideService(DryRun.DryRun, false)),
    );
  });

  it.layer(draftLayer, { buildPerTest: true })("the in-memory Draft", (it) => {
    /** Over a Draft of one file, at a Windows path. */
    const onWindows = Effect.provide(
      TestDraft.layer({ files: { "C:\\repo\\README.md": "# Repo" } }).pipe(
        Layer.provide(NodePath.layerWin32),
      ),
    );

    it.effect("keeps a directory when what it held is removed, as a disk does", () =>
      Effect.gen(function* () {
        const draft = yield* Draft.Draft;
        yield* draft.remove(Toy.at("templates/basic/src/index.ts"));
        yield* draft.commit.pipe(Effect.provideService(DryRun.DryRun, false));
        expect(yield* draft.exists(Toy.at("templates/basic/src"))).toBe(true);
        expect(yield* draft.readDirectory(Toy.at("templates/basic/src"))).toEqual([]);
      }),
    );

    it.effect("holds its own files inside a block that has another", () =>
      Effect.gen(function* () {
        const draft = yield* Draft.Draft;
        expect(yield* draft.readDirectory("/own")).toEqual(["notes.md"]);
        expect(yield* draft.exists(Toy.at("README.md"))).toBe(false);
      }).pipe(InMemory.withFiles({ "/own/notes.md": "- own" })),
    );

    it.effect("takes paths with backslashes between names", () =>
      Effect.gen(function* () {
        const draft = yield* Draft.Draft;
        yield* draft.writeFileString("C:\\repo\\docs\\notes.md", "- notes");
        expect(yield* draft.exists("C:\\repo\\docs")).toBe(true);
        expect(yield* draft.readDirectory("C:\\repo")).toEqual(["README.md", "docs"]);
      }).pipe(onWindows),
    );

    it.effect("commits to Windows paths, given Windows' `Path`", () =>
      Effect.gen(function* () {
        const draft = yield* Draft.Draft;
        yield* draft.writeFileString("C:\\repo\\docs\\notes.md", "- notes");
        yield* draft.commit;
        expect(yield* draft.readFileString("C:\\repo\\docs\\notes.md")).toBe("- notes");
        expect(yield* draft.readDirectory("C:\\repo")).toEqual(["README.md", "docs"]);
      }).pipe(onWindows, Effect.provideService(DryRun.DryRun, false)),
    );
  });
});

/**
 * Type-level: a program that uses the Draft doesn't compile until a layer gives
 * it one. If that stops holding, this fails `vpr check`. *
 * Each `@ts-expect-error` is the assertion: it says what is wrong, and fails
 * the check if the line ever compiles. An `@effect-diagnostics-next-line` turns
 * off the Effect language service's own report of the same mistake, which would
 * otherwise fail the check a second time.
 */
const needsDraft = Effect.flatMap(Draft.Draft, (draft) => draft.exists(Toy.at("README.md")));
// @ts-expect-error: the Draft is missing from the program's context
// @effect-diagnostics-next-line missingEffectContext:off
export const withoutDraft: Effect.Effect<boolean, PlatformError.PlatformError> = needsDraft;

/**
 * Type-level: a Draft in memory asks for the `Path` its paths are read with, so
 * a test says whose they are.
 */
// @ts-expect-error: the `Path` is missing from what the layer is given
// @effect-diagnostics-next-line missingLayerContext:off
export const withoutPath: Layer.Layer<Draft.Draft> = TestDraft.layer({ files: disk });

/**
 * Type-level: an after-commit action that can fail with an error nobody could
 * read, as Effect's own of a file is, must not compile. If it starts to, its
 * line fails `vpr check`.
 */
export const unreadableFailure = (draft: Draft.Service, fs: FileSystem.FileSystem) =>
  // @ts-expect-error: a PlatformError has no userMessage
  // @effect-diagnostics-next-line missingEffectError:off
  draft.afterCommitAction("tidy", fs.remove("/toy/a.txt"));
