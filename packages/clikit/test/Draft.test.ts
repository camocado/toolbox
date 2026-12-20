import { describe, expect, it } from "@effect/vitest";
import { Effect, Exit, type PlatformError, Ref } from "effect";
import { Command, Flag } from "effect/cli";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as TestDraft from "@camocado/clikit/testing/TestDraft";
import * as Output from "@camocado/clikit/Output";
import * as TestCli from "./TestCli.ts";

/**
 * The Draft through its public API: a small command run in-process, as a CLI
 * starts, over the in-memory layer, and the service itself for what a read sees.
 */

/** What the in-memory disk holds before each run. */
const disk = {
  [TestCli.at("README.md")]: "# Toy",
  [TestCli.at("old.txt")]: "stale",
  [TestCli.at("templates/basic/package.json")]: "{}",
  [TestCli.at("templates/basic/src/index.ts")]: "export {}",
};

/**
 * Makes each kind of change, some from what it read back, and queues two
 * after-commit actions, which record themselves in `ran`. `--no-install`
 * leaves the install to the person.
 */
const scaffold = (ran: Ref.Ref<ReadonlyArray<string>>) =>
  Command.make(
    "scaffold",
    {
      dryRun: DryRun.flag,
      install: Flag.Boolean("install").pipe(Flag.withDefault(true)),
    },
    ({ install }) =>
      Effect.gen(function* () {
        const draft = yield* Draft.Draft;
        const template = yield* draft.readFileString(TestCli.at("templates/basic/package.json"));
        yield* draft.writeFileString(TestCli.at("widget/package.json"), template);
        yield* draft.writeFileString(TestCli.at("notes.md"), "- widget");
        const notes = yield* draft.readFileString(TestCli.at("notes.md"));
        const readme = yield* draft.readFileString(TestCli.at("README.md"));
        yield* draft.writeFileString(TestCli.at("README.md"), `${readme}\n\n${notes}`);
        const manifest = yield* draft.readFileString(TestCli.at("widget/package.json"));
        yield* draft.writeFileString(TestCli.at("widget/package.json"), `${manifest}\n`);
        yield* draft.remove(TestCli.at("old.txt"));
        const record = (label: string) => Ref.update(ran, (labels) => [...labels, label]);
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
 * Run `scaffold` on `args` over the Draft in context, as a CLI starts; whether
 * it succeeded, and what the after-commit actions recorded.
 */
const runScaffold = Effect.fnUntraced(function* (args: ReadonlyArray<string>) {
  const ran = yield* Ref.make<ReadonlyArray<string>>([]);
  const exit = yield* TestCli.runCliExit({
    command: scaffold(ran),
    args,
    rootMarker: TestCli.ROOT_MARKER,
  });
  return { succeeded: Exit.isSuccess(exit), ran: yield* Ref.get(ran) };
});

const inMemory = TestDraft.layer({ files: disk });

describe("a command's Draft", () => {
  it.effect("reads back its own earlier writes before committing, and commits them", () =>
    Effect.gen(function* () {
      const { succeeded } = yield* runScaffold([]);
      expect(succeeded).toBe(true);
      expect(yield* TestCli.contentsAt("README.md")).toBe("# Toy\n\n- widget");
      expect(yield* TestCli.contentsAt("widget/package.json")).toBe("{}\n");
    }).pipe(Effect.provide(inMemory)),
  );
});

/** The scaffold's changes, as its Result reports them. */
const scaffoldChanges = [
  { _tag: "Create", path: TestCli.at("widget/package.json") },
  { _tag: "Create", path: TestCli.at("notes.md") },
  { _tag: "Update", path: TestCli.at("README.md") },
  { _tag: "Remove", path: TestCli.at("old.txt") },
];

describe("committing", () => {
  it.effect("applies the changes in order, then runs the after-commit actions in order", () =>
    Effect.gen(function* () {
      const { ran } = yield* runScaffold(["--json"]);
      expect(yield* TestCli.json).toEqual({
        dryRun: false,
        changes: scaffoldChanges,
        runs: ["vp install", "vp fmt"],
        userRuns: [],
      });
      expect(ran).toEqual(["vp install", "vp fmt"]);
      expect(yield* TestCli.contentsAt("old.txt")).toBeUndefined();
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("a later change to a file applies after an earlier one", () =>
    Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      yield* draft.writeFileString(TestCli.at("a.txt"), "first");
      yield* draft.remove(TestCli.at("a.txt"));
      yield* draft.writeFileString(TestCli.at("a.txt"), "back");
      yield* draft.remove(TestCli.at("README.md"));
      yield* draft.writeFileString(TestCli.at("README.md"), "# Again");
      const committed = yield* draft.commit.pipe(Effect.provideService(DryRun.DryRun, false));
      expect(committed.changes).toEqual([
        { _tag: "Create", path: TestCli.at("a.txt") },
        { _tag: "Remove", path: TestCli.at("a.txt") },
        { _tag: "Create", path: TestCli.at("a.txt") },
        { _tag: "Remove", path: TestCli.at("README.md") },
        { _tag: "Update", path: TestCli.at("README.md") },
      ]);
      expect(yield* TestCli.contentsAt("a.txt")).toBe("back");
      expect(yield* TestCli.contentsAt("README.md")).toBe("# Again");
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("a Draft with no changes still runs its after-commit actions", () =>
    Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      const ran = yield* Ref.make(0);
      yield* draft.afterCommitAction(
        "vp install",
        Ref.update(ran, (n) => n + 1),
      );
      yield* draft.afterCommitAction("vp fmt", Effect.void, { leaveToUser: true });
      const committed = yield* draft.commit.pipe(Effect.provideService(DryRun.DryRun, false));
      expect(committed).toEqual({
        dryRun: false,
        changes: [],
        runs: ["vp install"],
        userRuns: ["vp fmt"],
      });
      expect(yield* Ref.get(ran)).toBe(1);
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect(
    "holds nothing for a removal of what isn't there, or a write that changes nothing",
    () =>
      Effect.gen(function* () {
        const draft = yield* Draft.Draft;
        yield* draft.remove(TestCli.at("missing.txt"));
        yield* draft.writeFileString(TestCli.at("README.md"), "# Toy");
        const committed = yield* draft.commit.pipe(Effect.provideService(DryRun.DryRun, true));
        expect(committed.changes).toEqual([]);
      }).pipe(Effect.provide(inMemory)),
  );
});

describe("a dry run", () => {
  it.effect("changes nothing and runs nothing", () =>
    Effect.gen(function* () {
      const { succeeded, ran } = yield* runScaffold(["--dry-run"]);
      expect(succeeded).toBe(true);
      expect(ran).toEqual([]);
      expect(yield* TestCli.contentsAt("README.md")).toBe("# Toy");
      expect(yield* TestCli.contentsAt("old.txt")).toBe("stale");
      expect(yield* TestCli.contentsAt("notes.md")).toBeUndefined();
      expect(yield* TestCli.contentsAt("widget/package.json")).toBeUndefined();
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("reports what it would have done in a real run's shape", () =>
    Effect.gen(function* () {
      yield* runScaffold(["--dry-run", "--json"]);
      expect(yield* TestCli.json).toEqual({
        dryRun: true,
        changes: scaffoldChanges,
        runs: ["vp install", "vp fmt"],
        userRuns: [],
      });
    }).pipe(Effect.provide(inMemory)),
  );
});

describe("a Draft's Result as text", () => {
  it.effect("lists what a dry run would change and run", () =>
    Effect.gen(function* () {
      yield* runScaffold(["--dry-run"]);
      expect(yield* TestCli.stdoutLines).toEqual([
        "[dry run] nothing written. Would:",
        "  create widget/package.json",
        "  create notes.md",
        "  update README.md",
        "  remove old.txt",
        "  run    vp install",
        "  run    vp fmt",
      ]);
      expect(yield* TestCli.stderrLines).toEqual([]);
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("has a line per file a real run wrote or removed", () =>
    Effect.gen(function* () {
      yield* runScaffold([]);
      expect(yield* TestCli.stdoutLines).toEqual([
        "[created] widget/package.json",
        "[created] notes.md",
        "[updated] README.md",
        "[removed] old.txt",
      ]);
      expect(yield* TestCli.stderrLines).toEqual([]);
    }).pipe(Effect.provide(inMemory)),
  );
});

describe("an after-commit action left for the person", () => {
  it.effect("is named in the Result and advised on stderr, and doesn't run", () =>
    Effect.gen(function* () {
      const { ran } = yield* runScaffold(["--no-install", "--json"]);
      expect(yield* TestCli.json).toMatchObject({ runs: ["vp fmt"], userRuns: ["vp install"] });
      expect(ran).toEqual(["vp fmt"]);
      expect(yield* TestCli.stderrLines).toEqual(["[next] run vp install"]);
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("is advised under a dry run too", () =>
    Effect.gen(function* () {
      yield* runScaffold(["--no-install", "--dry-run"]);
      expect(yield* TestCli.stdoutLines).not.toContain("  run    vp install");
      expect(yield* TestCli.stderrLines).toEqual(["[next] run vp install"]);
    }).pipe(Effect.provide(inMemory)),
  );
});

describe("a read", () => {
  it.effect("sees the run's writes and removals in listings and existence checks", () =>
    Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      yield* draft.writeFileString(TestCli.at("widget/package.json"), "{}");
      yield* draft.writeFileString(TestCli.at("widget/src/index.ts"), "export {}");
      yield* draft.writeFileString(TestCli.at("widget/README.md"), "# Widget");
      yield* draft.remove(TestCli.at("widget/src"));
      expect(yield* draft.readDirectory(TestCli.at("widget"))).toEqual([
        "README.md",
        "package.json",
      ]);
      expect(yield* draft.exists(TestCli.at("widget/src/index.ts"))).toBe(false);
      expect(yield* draft.exists(TestCli.at("templates/basic/src/index.ts"))).toBe(true);
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("of a file that isn't there fails as Effect's FileSystem does", () =>
    Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      yield* draft.writeFileString(TestCli.at("gone.txt"), "soon");
      yield* draft.remove(TestCli.at("gone.txt"));
      const error = yield* Effect.flip(draft.readFileString(TestCli.at("gone.txt")));
      expect(error.reason._tag).toBe("NotFound");
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("a write that puts a file back as it was leaves no change to it", () =>
    Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      yield* draft.writeFileString(TestCli.at("README.md"), "half");
      yield* draft.writeFileString(TestCli.at("old.txt"), "fresh");
      yield* draft.writeFileString(TestCli.at("README.md"), "# Toy");
      expect(yield* TestCli.contentsAt("README.md")).toBe("# Toy");
      const { changes } = yield* draft.commit;
      expect(changes).toEqual([{ _tag: "Update", path: TestCli.at("old.txt") }]);
      expect(yield* TestCli.contentsAt("README.md")).toBe("# Toy");
    }).pipe(Effect.provideService(DryRun.DryRun, false), Effect.provide(inMemory)),
  );

  it.effect("a write that puts a file back is kept when the run removed it between", () =>
    Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      yield* draft.writeFileString(TestCli.at("README.md"), "half");
      yield* draft.remove(TestCli.at("README.md"));
      yield* draft.writeFileString(TestCli.at("README.md"), "# Toy");
      yield* draft.commit;
      expect(yield* TestCli.contentsAt("README.md")).toBe("# Toy");
    }).pipe(Effect.provideService(DryRun.DryRun, false), Effect.provide(inMemory)),
  );

  it.effect("a file can take the place of a directory the run removed", () =>
    Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      yield* draft.remove(TestCli.at("templates"));
      yield* draft.writeFileString(TestCli.at("templates"), "none");
      yield* draft.commit;
      expect(yield* TestCli.contentsAt("templates")).toBe("none");
    }).pipe(Effect.provideService(DryRun.DryRun, false), Effect.provide(inMemory)),
  );

  it.effect("a rewrite of a file is one change, with the last contents", () =>
    Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      yield* draft.writeFileString(TestCli.at("notes.md"), "one");
      yield* draft.writeFileString(TestCli.at("other.md"), "other");
      yield* draft.writeFileString(TestCli.at("notes.md"), "two");
      expect(yield* draft.readFileString(TestCli.at("notes.md"))).toBe("two");
      const committed = yield* draft.commit.pipe(Effect.provideService(DryRun.DryRun, true));
      expect(committed.changes).toEqual([
        { _tag: "Create", path: TestCli.at("notes.md") },
        { _tag: "Create", path: TestCli.at("other.md") },
      ]);
    }).pipe(Effect.provide(inMemory)),
  );
});

describe("the in-memory Draft", () => {
  it.effect("keeps a directory when what it held is removed, as a disk does", () =>
    Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      yield* draft.remove(TestCli.at("templates/basic/src/index.ts"));
      yield* draft.commit.pipe(Effect.provideService(DryRun.DryRun, false));
      expect(yield* draft.exists(TestCli.at("templates/basic/src"))).toBe(true);
      expect(yield* draft.readDirectory(TestCli.at("templates/basic/src"))).toEqual([]);
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("takes paths with backslashes between names", () =>
    Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      yield* draft.writeFileString("C:\\repo\\docs\\notes.md", "- notes");
      expect(yield* draft.exists("C:\\repo\\docs")).toBe(true);
      expect(yield* draft.readDirectory("C:\\repo")).toEqual(["README.md", "docs"]);
    }).pipe(Effect.provide(TestDraft.layer({ files: { "C:\\repo\\README.md": "# Repo" } }))),
  );
});

/**
 * Type-level: a program that uses the Draft doesn't compile until a layer gives
 * it one. If that stops holding, this fails `vpr check`.
 */
const needsDraft = Effect.flatMap(Draft.Draft, (draft) => draft.exists(TestCli.at("README.md")));
// @ts-expect-error: the Draft is missing from the program's context
// @effect-diagnostics-next-line missingEffectContext:off
export const withoutDraft: Effect.Effect<boolean, PlatformError.PlatformError> = needsDraft;
