/**
 * A command that checks: it changes nothing and fails listing what it found,
 * unless `--fix` has it fix what it can.
 *
 * The command holds its fixes in the Draft, reports what needs a decision to
 * `Findings`, and commits. `provide` makes that a dry run without `--fix`, and
 * `failOnFindings` turns what was found into the failure, so the handler is
 * the same for both and never reads the flag.
 *
 * @since 1.0.0
 */
import { Context, Effect, Option, Ref, Stdio } from "effect";
import { Command, Flag, Param } from "effect/cli";
import * as Ask from "./Ask.ts";
import * as Change from "./Change.ts";
import * as CliKitError from "./CliKitError.ts";
import * as Draft from "./Draft.ts";
import { DryRun } from "./DryRun.ts";
import * as Findings from "./Findings.ts";
import * as Arguments from "./internal/arguments.ts";
import * as BuiltIns from "./internal/built-ins.ts";
import * as JsonEdits from "./internal/json-edits.ts";
import * as CommandToRun from "./internal/command-to-run.ts";
import { withoutTrailingSeparator } from "./internal/paths.ts";

const FIX = "fix";

/**
 * How `named` tells `failOnFindings` which check held a change, by its path in
 * the Draft. Outside `failOnFindings` nothing reads it, so it records nothing.
 */
const RecordFix = Context.Reference<
  (fix: { readonly path: string; readonly check: string }) => Effect.Effect<void>
>("@camocado/clikit/Check/RecordFix", { defaultValue: () => () => Effect.void });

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

/** A change a dry run held, as the Finding `--fix` fixes. */
const fixable = Change.Change.match({
  Copy: ({ to }): Findings.Finding => ({ location: to, problem: "missing", fixable: true }),
  Create: ({ path }): Findings.Finding => ({ location: path, problem: "missing", fixable: true }),
  Update: ({ path }): Findings.Finding => ({
    location: path,
    problem: "out of date",
    fixable: true,
  }),
  Remove: ({ path }): Findings.Finding => ({
    location: path,
    problem: "shouldn't be there",
    fixable: true,
  }),
});

/**
 * Names a check run by a command that runs several, so each of its Findings
 * says which check it came from: `(pkg check)[package.json]: out of date`.
 *
 * **When to use**
 *
 * Use on each check inside a handler under `failOnFindings`. A command that is
 * a single check needs no name: the closing line has the command's.
 *
 * **Details**
 *
 * It names what the check reports to `Findings` and what it changes in the
 * Draft. The checks share one Draft, so commit it once, after the last of them:
 * one that can't run then leaves nothing written.
 *
 * **Gotchas**
 *
 * The Draft holds one change per file, and its Finding names the last check to
 * write that file, even one that wrote what was already there.
 *
 * **Example** (A command that runs two checks)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { Check, Draft, Findings } from "@camocado/clikit"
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
export const named = (name: string) =>
  Effect.fn("Check.named")(function* <A, E, R>(check: Effect.Effect<A, E, R>) {
    const draft = yield* Draft.Draft;
    const findings = yield* Findings.Findings;
    const recordFix = yield* RecordFix;
    // The path as the Draft reports it.
    const fixAt = (path: string) =>
      Effect.andThen(recordFix({ path: withoutTrailingSeparator(path), check: name }));
    return yield* check.pipe(
      Effect.provideService(Draft.Draft, {
        ...draft,
        writeFileString: (path, contents) =>
          draft.writeFileString(path, contents).pipe(fixAt(path)),
        copy: (from, to) => draft.copy(from, to).pipe(fixAt(to)),
        remove: (path) => draft.remove(path).pipe(fixAt(path)),
      }),
      Effect.provideService(Findings.Findings, {
        ...findings,
        report: (finding) => findings.report({ ...finding, check: name }),
      }),
    );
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
 * Fails a checking command's handler when it found anything, and otherwise
 * passes its Result on.
 *
 * **Details**
 *
 * Without `--fix`, each change the handler's Result reports is a fixable
 * Finding, listed ahead of those reported to `Findings`. A file changed with
 * `Json.edit` also says what in it is out of date. With `--fix`, those changes
 * are made, and only what was reported is left. It fails with
 * `CliKitError.CheckFailed`.
 *
 * A command that changes no files returns a Result without `dryRun` and
 * `changes`, and needs neither `flag` nor `provide`: only what it reported to
 * `Findings` fails it.
 *
 * It provides `Findings`, so it goes on the handler ahead of `Output.command`.
 * A command that finds something fixable and doesn't declare `flag` is a
 * defect: nothing could fix it.
 *
 * **Example** (A check that can fix what it finds)
 *
 * ```ts
 * import { Effect } from "effect"
 * import { Command } from "effect/cli"
 * import { Check, Draft, Findings, Output } from "@camocado/clikit"
 *
 * const check = Command.make("check", { fix: Check.flag }, () =>
 *   Effect.gen(function* () {
 *     const draft = yield* Draft.Draft
 *     const findings = yield* Findings.Findings
 *     yield* draft.writeFileString("/repo/generated.txt", "derived")
 *     yield* findings.report({ location: "/repo/owners.txt", problem: "has no owner; name one" })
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
  const checksByPath = yield* Ref.make<ReadonlyMap<string, string>>(new Map());
  const jsonEdits = yield* Ref.make<ReadonlyMap<string, JsonEdits.Edit>>(new Map());
  const result = yield* handler.pipe(
    Effect.provideService(Findings.Findings, collected),
    Effect.provideService(RecordFix, ({ path, check }) =>
      Ref.update(checksByPath, (all) => new Map([...all, [path, check]])),
    ),
    // Several edits are one, so what a later one puts back isn't listed.
    Effect.provideService(JsonEdits.RecordEdit, (edit) =>
      Ref.update(jsonEdits, (all) => {
        const path = withoutTrailingSeparator(edit.path);
        const before = all.get(path)?.before ?? edit.before;
        return new Map([...all, [path, { path, before, after: edit.after }]]);
      }),
    ),
  );
  const { dryRun = false, changes = [] } = result;
  const fixedBy = yield* Ref.get(checksByPath);
  const edits = yield* Ref.get(jsonEdits);
  const toFix = dryRun
    ? changes.map((change): Findings.Finding => {
        const finding = fixable(change);
        const check = fixedBy.get(finding.location);
        const edit = change._tag === "Update" ? edits.get(change.path) : undefined;
        const lines = edit === undefined ? [] : JsonEdits.differences(edit);
        return {
          ...finding,
          problem: [finding.problem, ...lines].join("\n"),
          ...(check === undefined ? {} : { check }),
        };
      })
    : [];
  const findings = [...toFix, ...(yield* collected.reported)];
  if (findings.length === 0) {
    return result;
  }
  const { command, toFix: fixCommand } = yield* commands;
  if (toFix.length === 0) {
    return yield* new CliKitError.CheckFailed({ findings, changes, command });
  }
  if (fixCommand === undefined) {
    return yield* Effect.die(
      new Error(`${command} found something fixable, but doesn't declare --${FIX}`),
    );
  }
  return yield* new CliKitError.CheckFailed({ findings, changes: [], command, fixCommand });
});
