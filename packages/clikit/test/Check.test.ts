import * as NodeFs from "node:fs";
import * as NodePath from "node:path";
import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import {
  ConfigProvider,
  Effect,
  Exit,
  Layer,
  type PlatformError,
  Ref,
  Runtime,
  Schema,
  Stdio,
} from "effect";
import { Argument, Command, TerminalCapabilities } from "effect/cli";
import { TestConsole } from "effect/testing";
import * as Check from "@camocado/clikit/Check";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Findings from "@camocado/clikit/Findings";
import * as Json from "@camocado/clikit/Json";
import * as Output from "@camocado/clikit/Output";
import { TestDraft } from "@camocado/clikit/testing";

/**
 * A check through its public API: a small command run in-process, as a CLI
 * starts, over the in-memory Draft.
 */

/** The root CliKit finds from here with `package.json` as its marker: this directory. */
const root = NodeFs.realpathSync(process.cwd());
const at = (relative: string) => NodePath.join(root, relative);

/** What `tidy` is asked to find in one run. */
interface Wrong {
  /** Holds a write over a file, a new file and a removal, and an after-commit action. */
  readonly fixable: boolean;
  /** Reports a Finding that needs a decision, before it holds any change. */
  readonly needsDecision: boolean;
}

/** `toy files check`: finds what `wrong` says, and records its after-commit action in `ran`. */
const toy = (wrong: Wrong, ran: Ref.Ref<ReadonlyArray<string>>) => {
  const config = { fix: Check.flag, dir: Argument.String("dir").pipe(Argument.optional) };
  const check = Command.make("check", config, () =>
    Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      const findings = yield* Findings.Findings;
      if (wrong.needsDecision) {
        yield* findings.report({
          location: at("owners.txt"),
          problem: "has no owner",
          fix: Findings.manual("name one"),
        });
      }
      if (wrong.fixable) {
        // `draft` is the one read above: a fix is followed whichever way it reaches the Draft.
        yield* findings.fix(
          "isn't tidy",
          Effect.gen(function* () {
            yield* draft.writeFileString(at("a.txt"), "fixed");
            yield* draft.writeFileString(at("new.txt"), "made");
            yield* draft.remove(at("old.txt"));
          }),
        );
        yield* draft.afterCommitAction(
          "format",
          Ref.update(ran, (labels) => [...labels, "format"]),
        );
      }
      return yield* draft.commit;
    }).pipe(
      Check.failOnFindings,
      Output.command({ result: Draft.Committed, text: Draft.outputText }),
    ),
  ).pipe(Check.provide);
  const files = Command.make("files").pipe(Command.withSubcommands([check]));
  return Command.make("toy").pipe(Command.withSubcommands([files]), CliKit.withRunMode);
};

const platform = (args: ReadonlyArray<string>) =>
  Layer.mergeAll(
    NodeServices.layer,
    Stdio.layerTest({ args: Effect.succeed(args) }),
    ConfigProvider.layer(ConfigProvider.fromUnknown({})),
    Layer.succeed(TerminalCapabilities.TerminalCapabilities, {
      canColor: false,
      canAnimate: false,
      canPrompt: false,
    }),
  );

/** Run `toy files check` with `flags`: its exit code, and the after-commit actions that ran. */
const runCheck = Effect.fnUntraced(function* (wrong: Wrong, flags: ReadonlyArray<string> = []) {
  const ran = yield* Ref.make<ReadonlyArray<string>>([]);
  const args = ["files", "check", ...flags];
  const exit = yield* Command.run(toy(wrong, ran), { version: "1.0.0" }).pipe(
    Effect.provide(
      Layer.provideMerge(CliKit.layer({ rootMarker: "package.json" }), platform(args)),
    ),
    Effect.exit,
  );
  return { exitCode: exitCodeOf(exit), ran: yield* Ref.get(ran) };
});

/** The exit code the process would end with, as Effect's runtime decides it. */
const exitCodeOf = <E>(exit: Exit.Exit<void, E>) => {
  let code = 0;
  // `defaultTeardown` hands the code to its callback synchronously.
  Runtime.defaultTeardown(exit, (exitCode) => (code = exitCode));
  return code;
};

/** What the Draft reads now, at `relative`, or `undefined` for nothing there. */
const contentsAt = (relative: string) =>
  Effect.flatMap(Draft.Draft, (draft) =>
    Effect.flatMap(draft.exists(at(relative)), (exists) =>
      exists ? draft.readFileString(at(relative)) : Effect.undefined,
    ),
  );

const stdoutLines = Effect.map(TestConsole.logLines, (lines) => lines.map(String));
const stderr = Effect.map(TestConsole.errorLines, (lines) => lines.map(String).join("\n"));

const inMemory = TestDraft.layer({ files: { [at("a.txt")]: "wrong", [at("old.txt")]: "stale" } });

const nothing: Wrong = { fixable: false, needsDecision: false };

describe("a check", () => {
  it.effect("that finds nothing exits 0 and prints its Result", () =>
    Effect.gen(function* () {
      expect((yield* runCheck(nothing, ["--json"])).exitCode).toBe(0);
      expect(JSON.parse((yield* stdoutLines).join("\n"))).toEqual({
        dryRun: true,
        changes: [],
        runs: [],
        userRuns: [],
      });
      expect(yield* stderr).toBe("");
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("that finds nothing prints nothing as text, with --fix or without", () =>
    Effect.gen(function* () {
      expect((yield* runCheck(nothing)).exitCode).toBe(0);
      expect((yield* runCheck(nothing, ["--fix"])).exitCode).toBe(0);
      expect(yield* stdoutLines).toEqual([]);
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("keeps a path given to it as typed in the command that fixes", () =>
    Effect.gen(function* () {
      yield* runCheck({ fixable: true, needsDecision: false }, [at("docs")]);
      const errors = yield* stderr;
      expect(errors).toContain("[a.txt]: isn't tidy");
      expect(errors).toContain(`3 fixable with toy files check ${at("docs")} --fix`);
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("fails listing every Finding, fixable ones first, and changes nothing", () =>
    Effect.gen(function* () {
      const { exitCode, ran } = yield* runCheck({ fixable: true, needsDecision: true });
      expect(exitCode).toBe(1);
      expect(yield* stderr).toContain(
        [
          "ERROR",
          "  [a.txt]: isn't tidy",
          "    --fix rewrites it",
          "  [new.txt]: isn't tidy",
          "    --fix creates it",
          "  [old.txt]: isn't tidy",
          "    --fix removes it",
          "  [owners.txt]: has no owner",
          "    name one",
          "  toy files check: 4 problems found, 3 fixable with toy files check --fix",
        ].join("\n"),
      );
      expect(yield* stdoutLines).toEqual([]);
      expect(ran).toEqual([]);
      expect(yield* contentsAt("a.txt")).toBe("wrong");
      expect(yield* contentsAt("new.txt")).toBeUndefined();
      expect(yield* contentsAt("old.txt")).toBe("stale");
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("suggests no --fix when none of its Findings is fixable", () =>
    Effect.gen(function* () {
      expect((yield* runCheck({ fixable: false, needsDecision: true })).exitCode).toBe(1);
      const errors = yield* stderr;
      expect(errors).toContain("  toy files check: 1 problem found");
      expect(errors).not.toContain("--fix");
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("under --json leaves stdout empty and suggests --fix beside the flags given", () =>
    Effect.gen(function* () {
      const flags = ["--fix=false", "--json"];
      expect((yield* runCheck({ fixable: true, needsDecision: false }, flags)).exitCode).toBe(1);
      expect(yield* stdoutLines).toEqual([]);
      expect(yield* stderr).toContain("3 fixable with toy files check --json --fix");
    }).pipe(Effect.provide(inMemory)),
  );
});

describe("a check with --fix", () => {
  it.effect("commits, runs the after-commit actions, and exits 0 when nothing is left", () =>
    Effect.gen(function* () {
      const run = yield* runCheck({ fixable: true, needsDecision: false }, ["--fix"]);
      expect(run).toEqual({ exitCode: 0, ran: ["format"] });
      expect(yield* stdoutLines).toEqual([
        "[updated] a.txt",
        "[created] new.txt",
        "[removed] old.txt",
      ]);
      expect(yield* contentsAt("a.txt")).toBe("fixed");
      expect(yield* contentsAt("new.txt")).toBe("made");
      expect(yield* contentsAt("old.txt")).toBeUndefined();
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("fixes what it can, then fails saying what it changed and what needs a decision", () =>
    Effect.gen(function* () {
      const run = yield* runCheck({ fixable: true, needsDecision: true }, ["--fix"]);
      expect(run).toEqual({ exitCode: 1, ran: ["format"] });
      expect(yield* contentsAt("a.txt")).toBe("fixed");
      expect(yield* stdoutLines).toEqual([]);
      expect(yield* stderr).toContain(
        [
          "[updated] a.txt",
          "[created] new.txt",
          "[removed] old.txt",
          "",
          "ERROR",
          "  [owners.txt]: has no owner",
          "    name one",
          "  toy files check: 1 problem found",
        ].join("\n"),
      );
    }).pipe(Effect.provide(inMemory)),
  );
});

describe("a check that declares no --fix", () => {
  it.effect("is a defect when it finds something fixable, since nothing could fix it", () =>
    Effect.gen(function* () {
      const check = Command.make("check", {}, () =>
        Effect.gen(function* () {
          const draft = yield* Draft.Draft;
          const findings = yield* Findings.Findings;
          yield* findings.fix("is wrong", draft.writeFileString(at("a.txt"), "fixed"));
          return yield* draft.commit;
        }).pipe(
          Effect.provideService(DryRun.DryRun, true),
          Check.failOnFindings,
          Output.command({ result: Draft.Committed, text: Draft.outputText }),
        ),
      );
      const exit = yield* Command.run(
        Command.make("toy").pipe(Command.withSubcommands([check]), CliKit.withRunMode),
        { version: "1.0.0" },
      ).pipe(Effect.provide(Layer.provideMerge(CliKit.layer(), platform(["check"]))), Effect.exit);
      expect(Exit.hasDies(exit)).toBe(true);
      expect(String(exit)).toContain(
        "toy check found something fixable, but doesn't declare --fix",
      );
    }).pipe(Effect.provide(inMemory)),
  );
});

describe("a check whose Result has no file changes", () => {
  /** `toy lint`, which reads no Draft and takes no --fix: reports `problems`, or counts what it read. */
  const runLint = (problems: ReadonlyArray<string>, flags: ReadonlyArray<string> = []) => {
    const lint = Command.make("lint", {}, () =>
      Effect.gen(function* () {
        const findings = yield* Findings.Findings;
        yield* Effect.forEach(problems, (problem) =>
          findings.report({ location: `${at("a.ts")}:3:1`, problem, fix: Findings.unknown }),
        );
        return { read: 2 };
      }).pipe(
        Check.failOnFindings,
        Output.command({
          result: Schema.Struct({ read: Schema.Int }),
          text: ({ read }) => Effect.succeed([`read ${read}`]),
        }),
      ),
    );
    return Command.run(
      Command.make("toy").pipe(Command.withSubcommands([lint]), CliKit.withRunMode),
      { version: "1.0.0" },
    ).pipe(
      Effect.provide(
        Layer.provideMerge(
          CliKit.layer({ rootMarker: "package.json" }),
          platform(["lint", ...flags]),
        ),
      ),
      Effect.exit,
      Effect.map(exitCodeOf),
    );
  };

  it.effect("passes its Result on as it is when it finds nothing", () =>
    Effect.gen(function* () {
      expect(yield* runLint([], ["--json"])).toBe(0);
      expect(JSON.parse((yield* stdoutLines).join("\n"))).toEqual({ read: 2 });
    }),
  );

  it.effect("fails listing its Findings, a problem's later lines indented under it", () =>
    Effect.gen(function* () {
      expect(yield* runLint(["is wrong.\n  Because of this.", "is also wrong"])).toBe(1);
      expect(yield* stdoutLines).toEqual([]);
      expect(yield* stderr).toContain(
        [
          "ERROR",
          "  [a.ts:3:1]: is wrong.",
          "      Because of this.",
          "  [a.ts:3:1]: is also wrong",
          "  toy lint: 2 problems found",
        ].join("\n"),
      );
    }),
  );
});

describe("a check that edits JSON", () => {
  /** A rule whose fix brings `config.json` to each of `after` in turn. */
  const brings = (problem: string, ...after: ReadonlyArray<Schema.Json>) =>
    Effect.flatMap(Findings.Findings, (findings) =>
      findings.fix(
        problem,
        Effect.forEach(after, (next) => Json.edit(at("config.json"), () => next)),
      ),
    );

  /** `toy json`: runs `rules` in order over `config.json`, which holds `before`. */
  const runJson = (before: Schema.Json, ...rules: ReadonlyArray<ReturnType<typeof brings>>) => {
    const check = Command.make("json", { fix: Check.flag }, () =>
      Effect.gen(function* () {
        yield* Effect.all(rules);
        return yield* (yield* Draft.Draft).commit;
      }).pipe(
        Check.failOnFindings,
        Output.command({ result: Draft.Committed, text: Draft.outputText }),
      ),
    ).pipe(Check.provide);
    return Command.run(
      Command.make("toy").pipe(Command.withSubcommands([check]), CliKit.withRunMode),
      { version: "1.0.0" },
    ).pipe(
      Effect.provide(
        Layer.provideMerge(CliKit.layer({ rootMarker: "package.json" }), platform(["json"])),
      ),
      Effect.exit,
      Effect.map(exitCodeOf),
      Effect.provide(TestDraft.layer({ files: { [at("config.json")]: JSON.stringify(before) } })),
    );
  };

  it.effect.each([
    {
      name: "a missing key",
      before: { exports: { "./*": "x" } },
      after: { exports: { "./*": "x", "./internal/*": null } },
      says: ['exports["./internal/*"] is missing; it should be null'],
    },
    {
      name: "a wrong value",
      before: { scripts: { build: "echo" } },
      after: { scripts: { build: "tsrs" } },
      says: ['scripts.build is "echo"; it should be "tsrs"'],
    },
    {
      name: "a key to drop",
      before: { publishConfig: { bin: "x", access: "public" } },
      after: { publishConfig: { access: "public" } },
      says: ["publishConfig.bin shouldn't be there"],
    },
    {
      name: "a list's items",
      before: { files: ["a", "b"] },
      after: { files: ["b", "c", "d"] },
      says: ['files is missing "c"', 'files is missing "d"', 'files shouldn\'t have "a"'],
    },
    {
      name: "a list's order",
      before: { files: ["a", "b"] },
      after: { files: ["b", "a"] },
      says: ['files is ["a","b"]; it should be ["b","a"]'],
    },
    {
      name: "a missing value too long to show",
      before: {},
      after: { long: { text: "x".repeat(200) } },
      says: ["long is missing"],
    },
    {
      name: "only the order of its keys",
      before: { a: 1, b: 2 },
      after: { b: 2, a: 1 },
      says: ["--fix rewrites it"],
    },
  ])("says what the fix changes in the file: $name", ({ before, after, says }) =>
    Effect.gen(function* () {
      expect(yield* runJson(before, brings("is wrong", after))).toBe(1);
      expect(yield* stderr).toContain(
        ["  [config.json]: is wrong", ...says.map((line) => `    ${line}`), "  toy json:"].join(
          "\n",
        ),
      );
    }),
  );

  it.effect("gives one Finding for a rule, however many edits its fix makes", () =>
    Effect.gen(function* () {
      const rule = brings("a and b are wrong", { a: 2, b: 1 }, { a: 2, b: 2 });
      expect(yield* runJson({ a: 1, b: 1 }, rule)).toBe(1);
      expect(yield* stderr).toContain(
        "[config.json]: a and b are wrong\n    a is 1; it should be 2\n    b is 1; it should be 2\n  toy json: 1 problem found",
      );
    }),
  );

  it.effect("gives each rule that changes a file a Finding, with its own edits under it", () =>
    Effect.gen(function* () {
      const rules = [
        brings("a is wrong", { a: 2, b: 1 }),
        brings("already right", { a: 2, b: 1 }),
        brings("b is wrong", { a: 2, b: 2 }),
      ];
      expect(yield* runJson({ a: 1, b: 1 }, ...rules)).toBe(1);
      expect(yield* stderr).toContain(
        [
          "  [config.json]: a is wrong",
          "    a is 1; it should be 2",
          "  [config.json]: b is wrong",
          "    b is 1; it should be 2",
          "  toy json: 2 problems found, 2 fixable with toy json --fix",
        ].join("\n"),
      );
    }),
  );

  it.effect("finds nothing when a fix leaves the file as it was", () =>
    Effect.gen(function* () {
      expect(yield* runJson({ a: 1 }, brings("a is wrong", { a: 2 }, { a: 1 }))).toBe(0);
    }),
  );
});

describe("a check whose rules are wrong", () => {
  /** `toy rules`, whose check is `rules`, run with `flags`. */
  const runRules = (
    rules: Effect.Effect<void, PlatformError.PlatformError, Draft.Draft | Findings.Findings>,
    flags: ReadonlyArray<string>,
  ) => {
    const check = Command.make("rules", { fix: Check.flag }, () =>
      Effect.andThen(
        rules,
        Effect.flatMap(Draft.Draft, (draft) => draft.commit),
      ).pipe(
        Check.failOnFindings,
        Output.command({ result: Draft.Committed, text: Draft.outputText }),
      ),
    ).pipe(Check.provide);
    return Command.run(
      Command.make("toy").pipe(Command.withSubcommands([check]), CliKit.withRunMode),
      { version: "1.0.0" },
    ).pipe(
      Effect.provide(Layer.provideMerge(CliKit.layer(), platform(["rules", ...flags]))),
      Effect.exit,
    );
  };

  /** What was at `relative` at the last commit, with what the Draft still holds dropped. */
  const committedAt = (relative: string) =>
    Effect.flatMap(Draft.Draft, (draft) =>
      draft.commit.pipe(
        Effect.provideService(DryRun.DryRun, true),
        Effect.andThen(contentsAt(relative)),
      ),
    );

  const writes = (contents: string) =>
    Effect.flatMap(Draft.Draft, (draft) => draft.writeFileString(at("a.txt"), contents));
  const fixes = (problem: string, contents: string) =>
    Effect.flatMap(Findings.Findings, (findings) => findings.fix(problem, writes(contents)));

  describe.each([{ flags: [] }, { flags: ["--fix"] }])("with flags $flags", ({ flags }) => {
    it.effect.each([
      { name: "alone", rules: writes("fixed") },
      { name: "after a fix to it", rules: Effect.andThen(fixes("is wrong", "half"), writes("x")) },
    ])("is a defect naming a file it changes outside a fix, $name", ({ rules }) =>
      Effect.gen(function* () {
        const exit = yield* runRules(rules, flags);
        expect(Exit.hasDies(exit)).toBe(true);
        expect(String(exit)).toContain(`${at("a.txt")} outside a fix`);
        expect(yield* committedAt("a.txt")).toBe("wrong");
      }).pipe(Effect.provide(inMemory)),
    );

    it.effect("is a defect naming a file one rule fixed and another put back", () =>
      Effect.gen(function* () {
        const rules = Effect.andThen(fixes("is wrong", "fixed"), fixes("is fixed", "wrong"));
        const exit = yield* runRules(rules, flags);
        expect(Exit.hasDies(exit)).toBe(true);
        expect(String(exit)).toContain(`${at("a.txt")} ends up as it was`);
        expect(yield* committedAt("a.txt")).toBe("wrong");
      }).pipe(Effect.provide(inMemory)),
    );

    it.effect("allows a file put back, then changed again", () =>
      Effect.gen(function* () {
        const rules = Effect.all([fixes("1", "fixed"), fixes("2", "wrong"), fixes("3", "right")]);
        expect(Exit.hasDies(yield* runRules(Effect.asVoid(rules), flags))).toBe(false);
      }).pipe(Effect.provide(inMemory)),
    );
  });

  it.effect("gives a Finding for what a fix changed before it failed, when the rule recovers", () =>
    Effect.gen(function* () {
      const rules = Effect.flatMap(Findings.Findings, (findings) =>
        findings
          .fix("is wrong", Effect.andThen(writes("half"), Effect.fail("stopped")))
          .pipe(Effect.ignore),
      );
      expect(exitCodeOf(yield* runRules(rules, []))).toBe(1);
      expect(yield* stderr).toContain("a.txt]: is wrong\n    --fix rewrites it");
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect.each([
    { flags: [], exitCode: 1 },
    { flags: ["--fix"], exitCode: 0 },
  ])(
    "allows a commit after the one that held the fixes, with flags $flags",
    ({ flags, exitCode }) =>
      Effect.gen(function* () {
        const dryRun = flags.length === 0;
        const rules = Effect.andThen(
          fixes("is wrong", "fixed"),
          Effect.flatMap(Draft.Draft, (draft) =>
            draft.commit.pipe(Effect.provideService(DryRun.DryRun, dryRun), Effect.orDie),
          ),
        );
        const exit = yield* runRules(Effect.asVoid(rules), flags);
        expect(Exit.hasDies(exit)).toBe(false);
        expect(exitCodeOf(exit)).toBe(exitCode);
        expect(yield* contentsAt("a.txt")).toBe(dryRun ? "wrong" : "fixed");
      }).pipe(Effect.provide(inMemory)),
  );

  it.effect("lists no file that a fix wrote and put back", () =>
    Effect.gen(function* () {
      const rules = Effect.flatMap(Findings.Findings, (findings) =>
        findings.fix("is wrong", Effect.andThen(writes("half"), writes("wrong"))),
      );
      expect(exitCodeOf(yield* runRules(rules, ["--fix"]))).toBe(0);
      expect(yield* stdoutLines).toEqual([]);
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("allows a write outside a fix of what the file already holds", () =>
    Effect.gen(function* () {
      expect(exitCodeOf(yield* runRules(writes("wrong"), []))).toBe(0);
    }).pipe(Effect.provide(inMemory)),
  );
});

describe("a command that runs several checks", () => {
  /** `toy doctor`: a check that fixes a file and reports another, then one that only reports. */
  const runDoctor = (flags: ReadonlyArray<string> = []) => {
    const files = Effect.gen(function* () {
      const draft = yield* Draft.Draft;
      const findings = yield* Findings.Findings;
      yield* findings.report({
        location: at("owners.txt"),
        problem: "has no owner",
        fix: Findings.manual("name one"),
      });
      yield* findings.fix("is wrong", draft.writeFileString(at("a.txt"), "fixed"));
      yield* findings.fix("has no copy", draft.copy(at("a.txt"), at("copy.txt")));
      yield* findings.fix("is stale", draft.remove(`${at("old.txt")}/`));
    });
    const lint = Effect.flatMap(Findings.Findings, (findings) =>
      findings.report({
        location: `${at("a.ts")}:3:1`,
        problem: "is wrong",
        fix: Findings.unknown,
      }),
    );
    const doctor = Command.make("doctor", { fix: Check.flag }, () =>
      Effect.gen(function* () {
        yield* files.pipe(Check.named("files check"));
        yield* lint.pipe(Check.named("lint"));
        return yield* (yield* Draft.Draft).commit;
      }).pipe(
        Check.failOnFindings,
        Output.command({ result: Draft.Committed, text: Draft.outputText }),
      ),
    ).pipe(Check.provide);
    return Command.run(
      Command.make("toy").pipe(Command.withSubcommands([doctor]), CliKit.withRunMode),
      { version: "1.0.0" },
    ).pipe(
      Effect.provide(
        Layer.provideMerge(
          CliKit.layer({ rootMarker: "package.json" }),
          platform(["doctor", ...flags]),
        ),
      ),
      Effect.exit,
      Effect.map(exitCodeOf),
    );
  };

  it.effect("names the check each Finding came from, fixable ones first", () =>
    Effect.gen(function* () {
      expect(yield* runDoctor()).toBe(1);
      expect(yield* stderr).toContain(
        [
          "ERROR",
          "  (files check) [a.txt]: is wrong",
          "    --fix rewrites it",
          "  (files check) [copy.txt]: has no copy",
          "    --fix creates it",
          "  (files check) [old.txt]: is stale",
          "    --fix removes it",
          "  (files check) [owners.txt]: has no owner",
          "    name one",
          "  (lint)        [a.ts:3:1]: is wrong",
          "  toy doctor: 5 problems found, 3 fixable with toy doctor --fix",
        ].join("\n"),
      );
      expect(yield* contentsAt("a.txt")).toBe("wrong");
    }).pipe(Effect.provide(inMemory)),
  );

  it.effect("with --fix names the check of each Finding left", () =>
    Effect.gen(function* () {
      expect(yield* runDoctor(["--fix"])).toBe(1);
      expect(yield* stderr).toContain(
        [
          "(files check) [updated] a.txt",
          "(files check) [copied] a.txt -> copy.txt",
          "(files check) [removed] old.txt",
          "",
          "ERROR",
          "  (files check) [owners.txt]: has no owner",
          "    name one",
          "  (lint)        [a.ts:3:1]: is wrong",
          "  toy doctor: 2 problems found",
        ].join("\n"),
      );
      expect(yield* contentsAt("a.txt")).toBe("fixed");
    }).pipe(Effect.provide(inMemory)),
  );
});

/**
 * Type-level: what must not compile. If any starts to, its line fails
 * `vpr check`.
 */
const changesAlone = Effect.succeed({ changes: [] });
// @ts-expect-error: dryRun is missing, so nothing says whether the changes were made
export const changesWithoutDryRun = Check.failOnFindings(changesAlone);

const reports = Effect.flatMap(Findings.Findings, (findings) =>
  findings.report({ location: "a.txt", problem: "wrong", fix: Findings.unknown }),
);
// @ts-expect-error: without failOnFindings, Findings is missing from the handler's context
// @effect-diagnostics-next-line missingEffectContext:off
export const withoutFailOnFindings: Effect.Effect<void> = reports;

export const incompleteFindings = (findings: Findings.Service) => [
  // @ts-expect-error: problem is missing
  findings.report({ location: "a.txt", fix: Findings.unknown }),
  // @ts-expect-error: fix is missing
  findings.report({ location: "a.txt", problem: "wrong" }),
  findings.report({
    location: "a.txt",
    problem: "wrong",
    // @ts-expect-error: only findings.fix, which is given the fix, says it is automatic
    fix: { _tag: "Automatic", lines: ["--fix rewrites it"] },
  }),
];
