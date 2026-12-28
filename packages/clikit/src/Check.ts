/**
 * A command that checks: it changes nothing and fails listing what it found,
 * unless `--fix` has it fix what it can.
 *
 * The command gives each rule's fix, or what a person has to fix, to
 * `Findings`, and commits. `provide` makes that a dry run without `--fix`, and
 * `failOnFindings` turns what was found into the failure, so the handler is
 * the same for both and never reads the flag.
 *
 * @since 1.0.0
 */
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Ref from "effect/Ref";
import * as Stdio from "effect/Stdio";
import * as Command from "effect/cli/Command";
import * as Flag from "effect/cli/Flag";
import * as Param from "effect/cli/Param";
import * as Ask from "./Ask.ts";
import * as CliKitError from "./CliKitError.ts";
import type * as Draft from "./Draft.ts";
import { DryRun } from "./DryRun.ts";
import * as Findings from "./Findings.ts";
import * as Arguments from "./internal/arguments.ts";
import * as BuiltIns from "./internal/builtIns.ts";
import * as CheckName from "./internal/checkNames.ts";
import { madeLine } from "./internal/changeText.ts";
import * as CommandToRun from "./internal/commandToRun.ts";
import * as DraftWatch from "./internal/draftWatch.ts";
import * as Spacer from "./internal/spacing.ts";

const FIX = "fix";

/**
 * What a check's Result may be: one that reports file changes as the Draft's
 * does, or one with neither field, from a command that changes no files.
 * `object &` is there because TypeScript refuses a Result that shares no field
 * with a type whose fields are all optional.
 */
type Checked =
  | Pick<Draft.Committed, "dryRun" | "changes">
  | (object & { readonly dryRun?: never; readonly changes?: never });

/**
 * The `--fix` flag to declare as `fix` in a checking command's config.
 *
 * @category constants
 * @since 1.0.0
 */
export const flag = Flag.Boolean(FIX).pipe(
  Flag.withDescription("Fix what can be fixed, then fail only on what needs a decision"),
  Flag.withDefault(false),
  Param.annotate(CommandToRun.ReplaceWhenAsked, true),
);

/**
 * Provides `DryRun` to the command handler from its parsed `fix` flag: a
 * check is a dry run unless it was given `--fix`.
 *
 * @category combinators
 * @since 1.0.0
 */
export const provide = <
  Name extends string,
  Input extends { readonly fix: boolean },
  ContextInput,
  E,
  R,
>(
  command: Command.Command<Name, Input, ContextInput, E, R>,
) => Command.provideSync(command, DryRun, (input) => !input.fix);

/**
 * Names a check run by a command that runs several, so each of its Findings
 * says which check it came from: `(pkg) [package.json]: has no name`.
 *
 * **When to use**
 *
 * Use on each check inside a handler under `failOnFindings`. A command that is
 * a single check needs no name: the closing line has the command's.
 *
 * **Details**
 *
 * The checks share one Draft, so commit it once, after the last of them: one
 * that can't run then leaves nothing written.
 *
 * **Example** (A command that runs two checks)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as Check from "@camocado/clikit/Check"
 * import * as Draft from "@camocado/clikit/Draft"
 * import * as Findings from "@camocado/clikit/Findings"
 *
 * declare const manifests: Effect.Effect<void, never, Draft.Draft | Findings.Findings>
 * declare const examples: Effect.Effect<void, never, Findings.Findings>
 *
 * const handler = Effect.gen(function* () {
 *   yield* manifests.pipe(Check.named("manifests"))
 *   yield* examples.pipe(Check.named("examples"))
 *   const draft = yield* Draft.Draft
 *   return yield* draft.commit
 * }).pipe(Check.failOnFindings)
 * ```
 *
 * @category combinators
 * @since 1.0.0
 */
export const named =
  (name: string) =>
  <A, E, R>(check: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
    Effect.provideService(check, CheckName.CheckName, name);

/**
 * Labels the text of a command that runs several checks as its Findings are
 * labelled: each line with the check it came from, padded so they line up.
 *
 * **Example** (Two checks that passed)
 *
 * ```ts
 * import * as Check from "@camocado/clikit/Check"
 *
 * const lines = Check.labelled([
 *   { name: "pkg", lines: ["[pass] 2 packages"] },
 *   { name: "ai-doc", lines: ["[pass] 3 files"] }
 * ])
 * // => ["(pkg)    [pass] 2 packages", "(ai-doc) [pass] 3 files"]
 * ```
 *
 * @category formatting
 * @since 1.0.0
 */
export const labelled = (
  checks: ReadonlyArray<{
    /** The name `named` gives it. */
    readonly name: string;
    readonly lines: ReadonlyArray<string>;
  }>,
): ReadonlyArray<string> => {
  const label = CheckName.labels(checks.map(({ name }) => name));
  return checks.flatMap(({ name, lines }) => lines.map((line) => `${label(name)}${line}`));
};

/**
 * Catches a check whose rules are wrong, before anything is written: one that
 * changes a file outside a fix, so no Finding says why, and one whose fixes to
 * a file cancel out, so `--fix` would leave what its Finding says is wrong.
 */
const makeWatch = Effect.fnUntraced(function* (findings: Findings.Service) {
  /** How many Findings earlier commits covered: their fixes are no longer in the Draft. */
  const committed = yield* Ref.make(0);
  return {
    // `Findings.fix` has a watch of its own for the fix it runs.
    beforeChange: (path) =>
      Effect.die(
        new Error(`a check changed ${path} outside a fix; give the change to findings.fix`),
      ),
    beforeCommit: Effect.fnUntraced(function* ({ before, after }) {
      const reported = yield* findings.reported;
      const earlier = yield* Ref.getAndSet(committed, reported.length);
      for (const { fix, location } of reported.slice(earlier)) {
        if (!Findings.Fix.guards.Automatic(fix)) continue;
        const was = yield* DraftWatch.entryAt(before, location);
        const is = yield* DraftWatch.entryAt(after, location);
        if (DraftWatch.isUnchanged({ before: was, after: is })) {
          return yield* Effect.die(
            new Error(`${location} ends up as it was: one rule fixed it and another put it back`),
          );
        }
      }
    }),
  } satisfies DraftWatch.Service;
});

/** The command being run, by its path, and the one to run to fix what it found. */
const commands = Effect.gen(function* () {
  const run = {
    root: yield* Ask.CommandTree,
    builtIns: BuiltIns.flags,
    args: yield* (yield* Stdio.Stdio).args,
  };
  const reading = yield* Arguments.read(run);
  const toFix = yield* CommandToRun.toRun({ ...run, asked: { name: FIX, kind: Param.flagKind } });
  return {
    command: Option.match(reading, {
      onNone: () => run.root.name,
      onSome: ({ commandPath }) => commandPath.join(" "),
    }),
    toFix,
  };
});

/**
 * Lists on stderr what `--fix` changed in a run that fails, since a failure
 * prints no Result: each change led by the check that asked for it, when named.
 */
const printFixed = Effect.fnUntraced(function* (options: {
  readonly changes: Draft.Committed["changes"];
  readonly reported: ReadonlyArray<Findings.Finding>;
}) {
  const line = yield* madeLine;
  const checkOf = new Map(options.reported.map(({ location, check }) => [location, check]));
  const made = options.changes.map((change) => ({
    check: checkOf.get(change.path),
    text: line(change),
  }));
  const label = CheckName.labels(made.flatMap(({ check }) => check ?? []));
  yield* (yield* Spacer.Spacer).close;
  for (const { check, text } of made) {
    yield* Console.error(check === undefined ? text : `${label(check)}${text}`);
  }
});

/**
 * Fails a checking command's handler when it found anything, and otherwise
 * passes its Result on.
 *
 * **Details**
 *
 * Without `--fix`, it lists every Finding, those `--fix` can fix first. With
 * it, those are fixed, and only the rest are left: what was fixed is listed on
 * stderr first, apart from the error. It fails with `CliKitError.CheckFailed`.
 *
 * A command that changes no files returns a Result without `dryRun` and
 * `changes`, and needs neither `flag` nor `provide`.
 *
 * It provides `Findings`, so it goes on the handler ahead of `Output.command`.
 *
 * **Gotchas**
 *
 * Three mistakes in a check are defects:
 *
 * - It changes a file outside `findings.fix`, so no Finding says why.
 * - One rule fixes a file and another puts it back.
 * - It finds something fixable and doesn't declare `flag`, so nothing could
 *   fix it.
 *
 * The first two are caught before anything is written.
 *
 * **Example** (A check that can fix what it finds)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as Command from "effect/cli/Command"
 * import * as Check from "@camocado/clikit/Check"
 * import * as Draft from "@camocado/clikit/Draft"
 * import * as Findings from "@camocado/clikit/Findings"
 * import * as Output from "@camocado/clikit/Output"
 *
 * const check = Command.make("check", { fix: Check.flag }, () =>
 *   Effect.gen(function* () {
 *     const draft = yield* Draft.Draft
 *     const findings = yield* Findings.Findings
 *     yield* findings.fix(
 *       "doesn't match its source",
 *       draft.writeFileString("/repo/generated.txt", "derived")
 *     )
 *     yield* findings.report({
 *       location: "/repo/owners.txt",
 *       problem: "has no owner",
 *       fix: Findings.manual("name one")
 *     })
 *     return yield* draft.commit
 *   }).pipe(
 *     Check.failOnFindings,
 *     Output.command({ result: Draft.Committed, text: Draft.outputText })
 *   )
 * ).pipe(Check.provide)
 * ```
 *
 * @category combinators
 * @since 1.0.0
 */
export const failOnFindings = Effect.fn("Check.failOnFindings")(function* <A extends Checked, E, R>(
  handler: Effect.Effect<A, E, R>,
) {
  const collected = yield* Findings.make;
  const watch = yield* makeWatch(collected);
  const result = yield* handler.pipe(
    Effect.provideService(Findings.Findings, collected),
    Effect.provideService(DraftWatch.Watch, watch),
  );
  const { dryRun, changes = [] } = result;
  const reported = yield* collected.reported;
  const isFixable = ({ fix }: Findings.Finding) => Findings.Fix.guards.Automatic(fix);
  // Committed, so fixed.
  const toFix = dryRun === false ? [] : reported.filter(isFixable);
  const findings = [...toFix, ...reported.filter((finding) => !isFixable(finding))];
  if (findings.length === 0) {
    return result;
  }
  const { command, toFix: commandToFix } = yield* commands;
  if (toFix.length === 0) {
    if (dryRun === false) {
      yield* printFixed({ changes, reported });
    }
    return yield* CliKitError.CheckFailed.make({ findings, command });
  }
  return yield* Option.match(commandToFix, {
    onNone: () =>
      Effect.die(new Error(`${command} found something fixable, but doesn't declare --${FIX}`)),
    onSome: (fixCommand) =>
      Effect.fail(CliKitError.CheckFailed.make({ findings, command, fixCommand })),
  });
});
