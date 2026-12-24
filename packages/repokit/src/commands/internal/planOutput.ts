/**
 * How the commands that plan and commit show what they did: the Result's text,
 * and the advice `Output.command` prints after it.
 */
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Draft from "@camocado/clikit/Draft";
import * as Style from "@camocado/clikit/Style";
import * as Members from "../../repo/Members.ts";
import * as PlanTools from "../../repo/PlanTools.ts";

/**
 * How text shows a Result: styled by meaning, with paths relative to the Repo root.
 *
 * @internal
 */
export interface Show {
  /** The run's style. */
  readonly style: Style.Service;
  /** An absolute path, relative to the Repo root, styled as `code`. */
  readonly path: (absolute: string) => string;
  /**
   * A status tag that leads a line, such as `[created]`, in the meaning of
   * what it reports. Only the word is styled.
   */
  readonly tag: (word: string, meaning: Exclude<Style.Meaning, "code" | "label">) => string;
}

/** @internal */
export const show: Effect.Effect<Show, never, Style.Style | Members.Members | Path.Path> =
  Effect.gen(function* () {
    const style = yield* Style.Style;
    const { root } = yield* Members.Members;
    const path = yield* Path.Path;
    return {
      style,
      path: (absolute) => style.code(path.relative(root, absolute)),
      tag: (word, meaning) => `[${style[meaning](word)}]`,
    };
  });

/**
 * The text of a deletion declined at its confirmation.
 *
 * @internal
 */
export const nothingDeleted = Effect.map(show, ({ tag }): ReadonlyArray<string> => [
  `${tag("aborted", "caution")} nothing deleted`,
]);

/** Instructions in the order to follow them, as one phrase: `a, then b`. */
const inOrder = (instructions: ReadonlyArray<string>) => instructions.join(", then ");

/**
 * The text of a planning command's Result: its dry run, or under a real run what `done` says.
 *
 * @internal
 */
export const planText = Effect.fnUntraced(function* (
  result: Draft.Committed,
  done: (show: Show) => ReadonlyArray<string>,
) {
  return yield* result.dryRun ? Draft.outputText(result) : Effect.map(show, done);
});

/** Why the operator runs each tool. */
const purpose: Record<PlanTools.Tool, string> = {
  "vp install": "to relink the repo's packages",
  "vp fmt": "to format what it wrote",
};

const isTool = Schema.is(PlanTools.Tool);

/**
 * The advice after a planning command's Result: the instruction to run what is the
 * operator's to run, when `--no-install` skipped the install. A dry run gives
 * the same instruction the real run would.
 *
 * @internal
 */
export const advice = (result: Pick<Draft.Committed, "userRuns">) =>
  Effect.map(show, (s): ReadonlyArray<string> =>
    result.userRuns.length === 0
      ? []
      : [
          `${s.tag("next", "info")} run ${inOrder(result.userRuns.map((tool) => (isTool(tool) ? `${s.style.code(tool)} ${purpose[tool]}` : s.style.code(tool))))}`,
        ],
  );
