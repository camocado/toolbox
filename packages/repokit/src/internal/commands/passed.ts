/**
 * The line a check prints when it finds nothing: `[pass]`, then what holds and
 * for how many.
 */
import * as Effect from "effect/Effect";
import * as PlanOutput from "./planOutput.ts";

/** @internal */
export const line = (options: {
  readonly count: number;
  /** What is said of none, such as `No packages to check`. */
  readonly none: string;
  /** What is said of one, such as `1 package is set up correctly`. */
  readonly one: string;
  /** What is said of more, such as `All 7 packages are set up correctly`. */
  readonly many: string;
}) => {
  const { count, none, one, many } = options;
  return Effect.map(
    PlanOutput.show,
    ({ tag }) => `${tag("pass", "success")} ${count === 0 ? none : count === 1 ? one : many}`,
  );
};
