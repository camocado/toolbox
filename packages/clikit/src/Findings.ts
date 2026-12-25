/**
 * What a check finds out of place, and the service its rules give Findings to.
 *
 * A Finding says what is wrong and how it is fixed. A rule that can fix what it
 * finds gives `fix` the fix itself, and the Finding comes from what that
 * changes, so the list and what `--fix` writes can't disagree. One that can't
 * gives `report` a Finding whose fix is `manual` or `unknown`. `keepFile` is
 * the fix for a file whose whole text is known, and `reportAll` reports a list.
 *
 * @since 1.0.0
 */
import * as Array from "effect/Array";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import type * as PlatformError from "effect/PlatformError";
import * as Ref from "effect/Ref";
import * as Result from "effect/Result";
import type * as Schema from "effect/Schema";
import * as Draft from "./Draft.ts";
import { CheckName } from "./internal/checkNames.ts";
import * as DraftWatch from "./internal/draftWatch.ts";
import * as FindingSchemas from "./internal/findingSchemas.ts";
import * as JsonEdits from "./internal/jsonEdits.ts";
import * as JsonText from "./internal/jsonText.ts";

/**
 * How a Finding is fixed.
 *
 * @category schemas
 * @since 1.0.0
 */
export const Fix: Schema.TaggedUnion<{
  /** The command's `--fix` fixes it, as only `Findings.fix` can say. */
  readonly Automatic: Schema.TaggedStruct<
    "Automatic",
    {
      /** What `--fix` changes, a line each. */
      readonly lines: Schema.NonEmptyArray<Schema.String>;
    }
  >;
  /** A person fixes it, since it needs a decision. */
  readonly Manual: Schema.TaggedStruct<
    "Manual",
    {
      /** What to do, such as `delete it, or make the package public`. */
      readonly advice: Schema.String;
    }
  >;
  /** The check can't say, such as for an error another tool found. */
  readonly Unknown: Schema.TaggedStruct<"Unknown", {}>;
}> = FindingSchemas.Fix;
/**
 * How a Finding is fixed.
 *
 * @category models
 * @since 1.0.0
 */
export type Fix = typeof Fix.Type;

/**
 * A fix for a person to make, saying what to do.
 *
 * @category constructors
 * @since 1.0.0
 */
export const manual = (advice: string) => Fix.cases.Manual.make({ advice });

/**
 * The fix of a Finding the check can't say how to fix.
 *
 * @category constructors
 * @since 1.0.0
 */
export const unknown = Fix.cases.Unknown.make({});

/**
 * Something a check found out of place, and how it is fixed.
 *
 * @category schemas
 * @since 1.0.0
 */
export const Finding: Schema.Struct<{
  /**
   * Where it is, as a person reads it in brackets: a file, a file with its
   * line and column, a package. A path is absolute, and prints relative to
   * `CliKit.Root`.
   */
  readonly location: Schema.String;
  /** Plain text: only what is wrong, since what to do about it is the fix's to say. */
  readonly problem: Schema.String;
  /** How it is fixed. */
  readonly fix: typeof Fix;
  /** The check that found it, in a command that runs several; `Check.named` sets it. */
  readonly check: Schema.optionalKey<Schema.String>;
}> = FindingSchemas.Finding;
/**
 * Something a check found out of place, and how it is fixed.
 *
 * @category models
 * @since 1.0.0
 */
export interface Finding extends Schema.Schema.Type<typeof Finding> {}

/**
 * A Finding as a rule reports it: one `--fix` can't fix.
 *
 * @category models
 * @since 1.0.0
 */
export interface Reported extends Pick<Finding, "location" | "problem"> {
  /** `manual` or `unknown`: only `fix`, which is given the fix, says it is automatic. */
  readonly fix: Exclude<Fix, { readonly _tag: "Automatic" }>;
}

/**
 * The shape of the `Findings` service.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /**
   * Runs a rule's fix against the Draft, and gives a Finding with `problem` for
   * each file that changes.
   */
  readonly fix: <A, E, R>(
    problem: string,
    fix: Effect.Effect<A, E, R>,
  ) => Effect.Effect<void, E | PlatformError.PlatformError, R>;
  /** Gives a Finding `--fix` can't fix. */
  readonly report: (finding: Reported) => Effect.Effect<void>;
  /** Every Finding given so far, in order. */
  readonly reported: Effect.Effect<ReadonlyArray<Finding>>;
}

/**
 * The run's Findings.
 *
 * **Details**
 *
 * `Check.failOnFindings` provides it to a command's handler, so one that
 * gives a Finding nothing would print doesn't compile.
 *
 * `fix` is the check too: one that changes nothing gives no Finding. One that
 * fails still gives a Finding for each file it changed first, since the Draft
 * holds those changes. Without `--fix`, the Draft is never written.
 *
 * **Example** (A rule that fixes, and one a person has to)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as Findings from "@camocado/clikit/Findings"
 * import * as Json from "@camocado/clikit/Json"
 *
 * const rules = Effect.gen(function* () {
 *   const findings = yield* Findings.Findings
 *   yield* findings.fix("has no owners", Json.edit("/repo/owners.json", () => ["@acme/core"]))
 *   yield* findings.report({
 *     location: "/repo/LICENSE",
 *     problem: "names no year",
 *     fix: Findings.manual("add the year of the first release")
 *   })
 * })
 * ```
 *
 * @category services
 * @since 1.0.0
 */
export class Findings extends Context.Service<Findings, Service>()("@camocado/clikit/Findings") {}

/**
 * Gives each Finding of a list, in its order: `report` for a rule that can find
 * several things at once, or none.
 *
 * **Example** (A rule that finds each file with no owner)
 *
 * ```ts
 * import * as Findings from "@camocado/clikit/Findings"
 *
 * declare const unowned: ReadonlyArray<string>
 *
 * const rule = Findings.reportAll(
 *   unowned.map((file) => ({
 *     location: file,
 *     problem: "has no owner",
 *     fix: Findings.manual("name one")
 *   }))
 * )
 * ```
 *
 * @category combinators
 * @since 1.0.0
 */
export const reportAll = Effect.fn("Findings.reportAll")(function* (
  found: ReadonlyArray<Reported>,
) {
  const findings = yield* Findings;
  yield* Effect.forEach(found, findings.report, { concurrency: 1, discard: true });
});

/**
 * Holds the file at `path` to `contents`, as a fix: gives a Finding with
 * `missing` when nothing is there, one with `different` when its text is
 * another, and none when it is right.
 *
 * **When to use**
 *
 * Use for a file whose whole text the check decides, such as a license copied
 * into each package. For part of one, give `fix` an edit, such as `Json.edit`.
 *
 * **Example** (A package's license, as the root has it)
 *
 * ```ts
 * import * as Findings from "@camocado/clikit/Findings"
 *
 * declare const rootLicense: string
 *
 * const rule = Findings.keepFile({
 *   path: "/repo/packages/widget/LICENSE",
 *   contents: rootLicense,
 *   missing: "has no LICENSE",
 *   different: "the LICENSE isn't the root's"
 * })
 * ```
 *
 * @category combinators
 * @since 1.0.0
 */
export const keepFile = Effect.fn("Findings.keepFile")(function* (options: {
  /** The file, absolute. */
  readonly path: string;
  /** All it should hold. */
  readonly contents: string;
  /** The problem when nothing is there. */
  readonly missing: string;
  /** The problem when it holds something else. */
  readonly different: string;
}) {
  const { path, contents, missing, different } = options;
  const draft = yield* Draft.Draft;
  const findings = yield* Findings;
  const problem = (yield* draft.exists(path)) ? different : missing;
  // A write of what the file already holds changes nothing, so it gives no Finding.
  yield* findings.fix(problem, draft.writeFileString(path, contents));
});

/** Reads the files as the run has left them when it runs. */
type ReadNow = Effect.Effect<DraftWatch.Reads>;

/** What `--fix` does to a file a fix changed, a line each. */
const changeLines = (options: {
  readonly before: DraftWatch.Entry;
  readonly after: DraftWatch.Entry;
  /** Whether `Json.edit` changed it, so its differences say what the fix does. */
  readonly isJson: boolean;
}): Array.NonEmptyReadonlyArray<string> => {
  const { before, after, isJson } = options;
  if (before._tag === "Nothing") return ["--fix creates it"];
  if (after._tag === "Nothing") return ["--fix removes it"];
  const differences =
    isJson && before._tag === "File" && after._tag === "File"
      ? Result.match(Result.all([JsonText.parse(before.text), JsonText.parse(after.text)]), {
          // The fix wrote JSON over a file that wasn't.
          onFailure: () => [],
          onSuccess: ([was, next]) => JsonEdits.differences({ before: was, after: next }),
        })
      : [];
  // None for JSON whose keys only change order.
  return Array.isReadonlyArrayNonEmpty(differences) ? differences : ["--fix rewrites it"];
};

/**
 * A `Findings` with nothing in it yet.
 *
 * **When to use**
 *
 * Use to run rules outside a checking command, and read what they found. A
 * command gets its own from `Check.failOnFindings`.
 *
 * @category constructors
 * @since 1.0.0
 */
export const make = Effect.gen(function* () {
  const reported = yield* Ref.make<ReadonlyArray<Finding>>([]);
  const add = Effect.fnUntraced(function* (finding: Omit<Finding, "check">) {
    const check = yield* CheckName;
    yield* Ref.update(reported, (all) => [
      ...all,
      { ...finding, ...(check === undefined ? {} : { check }) },
    ]);
  });

  return Findings.of({
    fix: Effect.fn("Findings.fix")(function* <A, E, R>(
      problem: string,
      fix: Effect.Effect<A, E, R>,
    ) {
      const watch = yield* DraftWatch.Watch;
      /** Each file the fix changes: what was there first, and how to read it now. */
      const touched = yield* Ref.make<
        ReadonlyMap<string, { readonly before: DraftWatch.Entry; readonly now: ReadNow }>
      >(new Map());
      const editedAsJson = yield* Ref.make<ReadonlySet<string>>(new Set());
      const exit = yield* fix.pipe(
        Effect.provideService(DraftWatch.Watch, {
          ...watch,
          beforeChange: Effect.fnUntraced(function* (path: string, now: ReadNow) {
            if (!(yield* Ref.get(touched)).has(path)) {
              const read = yield* now;
              const before = yield* DraftWatch.entryAt(read, path);
              yield* Ref.update(touched, (all) => new Map([...all, [path, { before, now }]]));
            }
          }),
        }),
        Effect.provideService(JsonEdits.RecordEdit, (path) =>
          Ref.update(editedAsJson, (all) => new Set([...all, path])),
        ),
        // What it changed before failing stays in the Draft, so it has Findings too.
        Effect.exit,
      );
      const jsonFiles = yield* Ref.get(editedAsJson);
      for (const [path, { before, now }] of yield* Ref.get(touched)) {
        const read = yield* now;
        const after = yield* DraftWatch.entryAt(read, path);
        if (!DraftWatch.isUnchanged({ before, after })) {
          const lines = changeLines({ before, after, isJson: jsonFiles.has(path) });
          yield* add({ location: path, problem, fix: Fix.cases.Automatic.make({ lines }) });
        }
      }
      yield* exit;
    }),
    report: Effect.fn("Findings.report")(function* (finding: Reported) {
      yield* add(finding);
    }),
    reported: Ref.get(reported),
  });
});
