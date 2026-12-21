import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import type * as PlatformError from "effect/PlatformError";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import * as Argument from "effect/cli/Argument";
import * as Command from "effect/cli/Command";
import * as Check from "@camocado/clikit/Check";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Findings from "@camocado/clikit/Findings";
import * as Json from "@camocado/clikit/Json";
import * as Output from "@camocado/clikit/Output";
import * as TestDraft from "@camocado/clikit/testing/TestDraft";
import * as InMemory from "./utils/inMemory.ts";
import * as Toy from "./utils/toy.ts";

/**
 * A check through its public API: a small command run in-process, as a CLI
 * starts, over the in-memory Draft.
 */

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
          location: Toy.at("owners.txt"),
          problem: "has no owner",
          fix: Findings.manual("name one"),
        });
      }
      if (wrong.fixable) {
        // `draft` is the one read above: a fix is followed whichever way it reaches the Draft.
        yield* findings.fix(
          "isn't tidy",
          Effect.gen(function* () {
            yield* draft.writeFileString(Toy.at("a.txt"), "fixed");
            yield* draft.writeFileString(Toy.at("new.txt"), "made");
            yield* draft.remove(Toy.at("old.txt"));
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
  return Command.make("toy").pipe(Command.withSubcommands([files]));
};

/** Run `toy files check` with `flags`: how it went, and the after-commit actions that ran. */
const runCheck = Effect.fnUntraced(function* (wrong: Wrong, flags: ReadonlyArray<string> = []) {
  const ran = yield* Ref.make<ReadonlyArray<string>>([]);
  const args = ["files", "check", ...flags];
  const run = yield* Toy.run({ command: toy(wrong, ran), args, rootMarker: Toy.ROOT_MARKER });
  return { ...run, ran: yield* Ref.get(ran) };
});

/** Run `toy`, whose one command is `command`, on `args`; how it ended. */
const runToy = <Name extends string, Input, ContextInput, E, R>(
  command: Command.Command<Name, Input, ContextInput, E, R>,
  args: ReadonlyArray<string>,
) =>
  Toy.run({
    command: Command.make("toy").pipe(Command.withSubcommands([command])),
    args,
    rootMarker: Toy.ROOT_MARKER,
  });

/** Run `toy <name>`, a check of `rules` that then commits, with `flags`; how it ended. */
const runChecking = <E>(
  name: string,
  rules: Effect.Effect<unknown, E, Draft.Draft | Findings.Findings>,
  flags: ReadonlyArray<string> = [],
) => {
  const check = Command.make(name, { fix: Check.flag }, () =>
    Effect.andThen(
      rules,
      Effect.flatMap(Draft.Draft, (draft) => draft.commit),
    ).pipe(
      Check.failOnFindings,
      Output.command({ result: Draft.Committed, text: Draft.outputText }),
    ),
  ).pipe(Check.provide);
  return runToy(check, [name, ...flags]);
};

const draftLayer = TestDraft.layer({
  files: { [Toy.at("a.txt")]: "wrong", [Toy.at("old.txt")]: "stale" },
});

const nothing: Wrong = { fixable: false, needsDecision: false };

layer(NodeServices.layer)((it) => {
  it.layer(draftLayer, { buildPerTest: true })("a check", (it) => {
    it.effect("that finds nothing prints its Result", () =>
      Effect.gen(function* () {
        const outcome = yield* runCheck(nothing, ["--json"]);
        expect(JSON.parse(outcome.stdout)).toEqual({
          dryRun: true,
          changes: [],
          runs: [],
          userRuns: [],
        });
      }),
    );

    it.effect.each([{ flags: [] }, { flags: ["--fix"] }])(
      "that finds nothing, with $flags, exits 0",
      ({ flags }) =>
        Effect.gen(function* () {
          expect((yield* runCheck(nothing, flags)).code).toBe(0);
        }),
    );

    it.effect.each([{ flags: [] }, { flags: ["--fix"] }])(
      "that finds nothing, with $flags, prints nothing as text",
      ({ flags }) =>
        Effect.gen(function* () {
          expect((yield* runCheck(nothing, flags)).stdout).toBe("");
        }),
    );

    it.effect.each([
      { finds: "something fixable", flags: [], wrong: { fixable: true, needsDecision: false } },
      {
        finds: "what needs a decision, after --fix",
        flags: ["--fix"],
        wrong: { fixable: true, needsDecision: true },
      },
    ])("that finds $finds exits 1", ({ flags, wrong }) =>
      Effect.gen(function* () {
        expect((yield* runCheck(wrong, flags)).code).toBe(1);
      }),
    );

    it.effect("keeps a path given to it as typed in the command that fixes", () =>
      Effect.gen(function* () {
        const { stderr: errors } = yield* runCheck({ fixable: true, needsDecision: false }, [
          Toy.at("docs"),
        ]);
        expect(errors).toContain(`3 fixable with toy files check ${Toy.at("docs")} --fix`);
      }),
    );

    it.effect("fails listing every Finding, fixable ones first", () =>
      Effect.gen(function* () {
        const { stderr } = yield* runCheck({ fixable: true, needsDecision: true });
        expect(stderr).toContain(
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
      }),
    );

    it.effect("without --fix runs no after-commit action", () =>
      Effect.gen(function* () {
        expect((yield* runCheck({ fixable: true, needsDecision: false })).ran).toEqual([]);
      }),
    );

    it.effect("without --fix changes no file", () =>
      Effect.gen(function* () {
        yield* runCheck({ fixable: true, needsDecision: false });
        expect(yield* Toy.contentsAt("a.txt")).toBe("wrong");
        expect(yield* Toy.contentsAt("new.txt")).toBeUndefined();
        expect(yield* Toy.contentsAt("old.txt")).toBe("stale");
      }),
    );

    it.effect("suggests no --fix when none of its Findings is fixable", () =>
      Effect.gen(function* () {
        const outcome = yield* runCheck({ fixable: false, needsDecision: true });
        expect(outcome.stderr).toContain("  toy files check: 1 problem found");
        expect(outcome.stderr).not.toContain("--fix");
      }),
    );

    it.effect("that fails under --json leaves stdout empty", () =>
      Effect.gen(function* () {
        const outcome = yield* runCheck({ fixable: true, needsDecision: false }, ["--json"]);
        expect(outcome.stdout).toBe("");
      }),
    );

    it.effect("suggests --fix in place of --fix=false, beside the other flags given", () =>
      Effect.gen(function* () {
        const flags = ["--fix=false", "--json"];
        const outcome = yield* runCheck({ fixable: true, needsDecision: false }, flags);
        expect(outcome.stderr).toContain("3 fixable with toy files check --json --fix");
      }),
    );
  });

  it.layer(draftLayer, { buildPerTest: true })("a check with --fix", (it) => {
    it.effect("exits 0 when nothing is left", () =>
      Effect.gen(function* () {
        const run = yield* runCheck({ fixable: true, needsDecision: false }, ["--fix"]);
        expect(run.code).toBe(0);
      }),
    );

    it.effect("runs the after-commit actions", () =>
      Effect.gen(function* () {
        const run = yield* runCheck({ fixable: true, needsDecision: false }, ["--fix"]);
        expect(run.ran).toEqual(["format"]);
      }),
    );

    it.effect("commits its fixes", () =>
      Effect.gen(function* () {
        yield* runCheck({ fixable: true, needsDecision: false }, ["--fix"]);
        expect(yield* Toy.contentsAt("a.txt")).toBe("fixed");
        expect(yield* Toy.contentsAt("new.txt")).toBe("made");
        expect(yield* Toy.contentsAt("old.txt")).toBeUndefined();
      }),
    );

    it.effect("commits its fixes when a Finding that needs a decision is left", () =>
      Effect.gen(function* () {
        yield* runCheck({ fixable: true, needsDecision: true }, ["--fix"]);
        expect(yield* Toy.contentsAt("a.txt")).toBe("fixed");
      }),
    );

    it.effect("then fails, saying what it changed and what needs a decision", () =>
      Effect.gen(function* () {
        const run = yield* runCheck({ fixable: true, needsDecision: true }, ["--fix"]);
        expect(run.stderr).toContain(
          [
            "[updated] a.txt",
            "[created] new.txt",
            "[removed] old.txt",
            "",
            "ERROR",
            "  [owners.txt]: has no owner",
            "    name one",
          ].join("\n"),
        );
      }),
    );
  });

  it.layer(draftLayer, { buildPerTest: true })("a check that declares no --fix", (it) => {
    it.effect("is a defect when it finds something fixable, since nothing could fix it", () =>
      Effect.gen(function* () {
        const check = Command.make("check", {}, () =>
          Effect.gen(function* () {
            const draft = yield* Draft.Draft;
            const findings = yield* Findings.Findings;
            yield* findings.fix("is wrong", draft.writeFileString(Toy.at("a.txt"), "fixed"));
            return yield* draft.commit;
          }).pipe(
            Effect.provideService(DryRun.DryRun, true),
            Check.failOnFindings,
            Output.command({ result: Draft.Committed, text: Draft.outputText }),
          ),
        );
        const { exit } = yield* runToy(check, ["check"]);
        expect(Exit.hasDies(exit)).toBe(true);
        expect(String(exit)).toContain(
          "toy check found something fixable, but doesn't declare --fix",
        );
      }),
    );
  });

  describe("a check whose Result has no file changes", () => {
    /** `toy lint`, which reads no Draft and takes no --fix: reports `problems`, or counts what it read. */
    const runLint = (problems: ReadonlyArray<string>, flags: ReadonlyArray<string> = []) => {
      const lint = Command.make("lint", {}, () =>
        Effect.gen(function* () {
          const findings = yield* Findings.Findings;
          yield* Effect.forEach(problems, (problem) =>
            findings.report({
              location: `${Toy.at("a.ts")}:3:1`,
              problem,
              fix: Findings.unknown,
            }),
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
      return runToy(lint, ["lint", ...flags]);
    };

    it.effect("passes its Result on as it is when it finds nothing", () =>
      Effect.gen(function* () {
        const outcome = yield* runLint([], ["--json"]);
        expect(JSON.parse(outcome.stdout)).toEqual({ read: 2 });
      }),
    );

    it.effect("fails listing its Findings, a problem's later lines indented under it", () =>
      Effect.gen(function* () {
        const outcome = yield* runLint(["is wrong.\n  Because of this.", "is also wrong"]);
        expect(outcome.stderr).toContain(
          ["  [a.ts:3:1]: is wrong.", "      Because of this.", "  [a.ts:3:1]: is also wrong"].join(
            "\n",
          ),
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
          Effect.forEach(after, (next) => Json.edit(Toy.at("config.json"), () => next)),
        ),
      );

    /** `toy json`: runs `rules` in order over `config.json`, which holds `before`. */
    const runJson = (before: Schema.Json, ...rules: ReadonlyArray<ReturnType<typeof brings>>) =>
      runChecking("json", Effect.all(rules)).pipe(
        InMemory.withFiles({ [Toy.at("config.json")]: JSON.stringify(before) }),
      );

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
        const outcome = yield* runJson(before, brings("is wrong", after));
        expect(outcome.stderr).toContain(
          ["  [config.json]: is wrong", ...says.map((line) => `    ${line}`), "  toy json:"].join(
            "\n",
          ),
        );
      }),
    );

    it.effect("gives one Finding for a rule, however many edits its fix makes", () =>
      Effect.gen(function* () {
        const rule = brings("a and b are wrong", { a: 2, b: 1 }, { a: 2, b: 2 });
        const outcome = yield* runJson({ a: 1, b: 1 }, rule);
        expect(outcome.stderr).toContain(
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
        const outcome = yield* runJson({ a: 1, b: 1 }, ...rules);
        expect(outcome.stderr).toContain(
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
        expect((yield* runJson({ a: 1 }, brings("a is wrong", { a: 2 }, { a: 1 }))).code).toBe(0);
      }),
    );
  });

  it.layer(draftLayer, { buildPerTest: true })("a check whose rules are wrong", (it) => {
    /** `toy rules`, whose check is `rules`, run with `flags`. */
    const runRules = (
      rules: Effect.Effect<void, PlatformError.PlatformError, Draft.Draft | Findings.Findings>,
      flags: ReadonlyArray<string>,
    ) => runChecking("rules", rules, flags);

    /** What was at `relative` at the last commit, with what the Draft still holds dropped. */
    const committedAt = (relative: string) =>
      Effect.flatMap(Draft.Draft, (draft) =>
        draft.commit.pipe(
          Effect.provideService(DryRun.DryRun, true),
          Effect.andThen(Toy.contentsAt(relative)),
        ),
      );

    const writes = (contents: string) =>
      Effect.flatMap(Draft.Draft, (draft) => draft.writeFileString(Toy.at("a.txt"), contents));
    const fixes = (problem: string, contents: string) =>
      Effect.flatMap(Findings.Findings, (findings) => findings.fix(problem, writes(contents)));

    describe.each([{ flags: [] }, { flags: ["--fix"] }])("with flags $flags", ({ flags }) => {
      it.effect.each([
        { name: "alone", rules: writes("fixed") },
        {
          name: "after a fix to it",
          rules: Effect.andThen(fixes("is wrong", "half"), writes("x")),
        },
      ])("is a defect naming a file it changes outside a fix, $name", ({ rules }) =>
        Effect.gen(function* () {
          const { exit } = yield* runRules(rules, flags);
          expect(Exit.hasDies(exit)).toBe(true);
          expect(String(exit)).toContain(`${Toy.at("a.txt")} outside a fix`);
        }),
      );

      it.effect("changes no file when a rule changes one outside a fix", () =>
        Effect.gen(function* () {
          yield* runRules(writes("fixed"), flags);
          expect(yield* committedAt("a.txt")).toBe("wrong");
        }),
      );

      it.effect("is a defect naming a file one rule fixed and another put back", () =>
        Effect.gen(function* () {
          const rules = Effect.andThen(fixes("is wrong", "fixed"), fixes("is fixed", "wrong"));
          const { exit } = yield* runRules(rules, flags);
          expect(Exit.hasDies(exit)).toBe(true);
          expect(String(exit)).toContain(`${Toy.at("a.txt")} ends up as it was`);
        }),
      );

      it.effect("allows a file put back, then changed again", () =>
        Effect.gen(function* () {
          const rules = Effect.all([fixes("1", "fixed"), fixes("2", "wrong"), fixes("3", "right")]);
          const { exit } = yield* runRules(Effect.asVoid(rules), flags);
          expect(Exit.hasDies(exit)).toBe(false);
        }),
      );
    });

    it.effect(
      "gives a Finding for what a fix changed before it failed, when the rule recovers",
      () =>
        Effect.gen(function* () {
          const rules = Effect.flatMap(Findings.Findings, (findings) =>
            findings
              .fix("is wrong", Effect.andThen(writes("half"), Effect.fail("stopped")))
              .pipe(Effect.ignore),
          );
          const outcome = yield* runRules(rules, []);
          expect(outcome.stderr).toContain("a.txt]: is wrong\n    --fix rewrites it");
        }),
    );

    it.effect.each([{ flags: [] }, { flags: ["--fix"] }])(
      "allows a commit after the one that held the fixes, with flags $flags",
      ({ flags }) =>
        Effect.gen(function* () {
          const rules = Effect.andThen(
            fixes("is wrong", "fixed"),
            Effect.flatMap(Draft.Draft, (draft) =>
              draft.commit.pipe(
                Effect.provideService(DryRun.DryRun, flags.length === 0),
                Effect.orDie,
              ),
            ),
          );
          const { exit } = yield* runRules(Effect.asVoid(rules), flags);
          expect(Exit.hasDies(exit)).toBe(false);
        }),
    );

    it.effect("lists no file that a fix wrote and put back", () =>
      Effect.gen(function* () {
        const rules = Effect.flatMap(Findings.Findings, (findings) =>
          findings.fix("is wrong", Effect.andThen(writes("half"), writes("wrong"))),
        );
        const outcome = yield* runRules(rules, ["--fix"]);
        expect(outcome.stdout).toBe("");
      }),
    );

    it.effect("allows a write outside a fix of what the file already holds", () =>
      Effect.gen(function* () {
        expect((yield* runRules(writes("wrong"), [])).code).toBe(0);
      }),
    );
  });

  it.layer(draftLayer, { buildPerTest: true })("a command that runs several checks", (it) => {
    /** `toy doctor`: a check that fixes a file and reports another, then one that only reports. */
    const runDoctor = (flags: ReadonlyArray<string> = []) => {
      const files = Effect.gen(function* () {
        const draft = yield* Draft.Draft;
        const findings = yield* Findings.Findings;
        yield* findings.report({
          location: Toy.at("owners.txt"),
          problem: "has no owner",
          fix: Findings.manual("name one"),
        });
        yield* findings.fix("is wrong", draft.writeFileString(Toy.at("a.txt"), "fixed"));
        yield* findings.fix("is missing", draft.writeFileString(Toy.at("b.txt"), "new"));
        yield* findings.fix("is stale", draft.remove(`${Toy.at("old.txt")}/`));
      });
      const lint = Effect.flatMap(Findings.Findings, (findings) =>
        findings.report({
          location: `${Toy.at("a.ts")}:3:1`,
          problem: "is wrong",
          fix: Findings.unknown,
        }),
      );
      return runChecking(
        "doctor",
        files.pipe(Check.named("files check"), Effect.andThen(lint.pipe(Check.named("lint")))),
        flags,
      );
    };

    it.effect("counts the Findings of every check, and suggests its own --fix", () =>
      Effect.gen(function* () {
        expect((yield* runDoctor()).stderr).toContain(
          "  toy doctor: 5 problems found, 3 fixable with toy doctor --fix",
        );
      }),
    );

    it.effect("names the check each Finding came from, fixable ones first", () =>
      Effect.gen(function* () {
        const outcome = yield* runDoctor();
        expect(outcome.stderr).toContain(
          [
            "  (files check) [a.txt]: is wrong",
            "    --fix rewrites it",
            "  (files check) [b.txt]: is missing",
            "    --fix creates it",
            "  (files check) [old.txt]: is stale",
            "    --fix removes it",
            "  (files check) [owners.txt]: has no owner",
            "    name one",
            "  (lint)        [a.ts:3:1]: is wrong",
          ].join("\n"),
        );
      }),
    );

    it.effect("with --fix names the check of each Finding left", () =>
      Effect.gen(function* () {
        const outcome = yield* runDoctor(["--fix"]);
        expect(outcome.stderr).toContain(
          [
            "(files check) [updated] a.txt",
            "(files check) [created] b.txt",
            "(files check) [removed] old.txt",
            "",
            "ERROR",
            "  (files check) [owners.txt]: has no owner",
            "    name one",
            "  (lint)        [a.ts:3:1]: is wrong",
          ].join("\n"),
        );
      }),
    );
  });
});

/**
 * Type-level: what must not compile. If any starts to, its line fails
 * `vpr check`. *
 * Each `@ts-expect-error` is the assertion: it says what is wrong, and fails
 * the check if the line ever compiles. An `@effect-diagnostics-next-line` turns
 * off the Effect language service's own report of the same mistake, which would
 * otherwise fail the check a second time.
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
