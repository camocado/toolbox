import { Effect, Path } from "effect";
import * as Change from "../Change.ts";
import * as CliKit from "../CliKit.ts";
import * as Style from "../Style.ts";

/**
 * How a change that was made reads as a line, such as `[updated] a.txt`, its
 * path relative to `CliKit.Root`.
 *
 * @internal
 */
export const madeLine = Effect.gen(function* () {
  const style = yield* Style.Style;
  const root = yield* CliKit.Root;
  const path = yield* Path.Path;
  const show = (absolute: string) => style.code(path.relative(root, absolute));
  return Change.Change.match({
    Copy: ({ from, to }) => `[${style.addition("copied")}] ${show(from)} -> ${show(to)}`,
    Create: ({ path }) => `[${style.addition("created")}] ${show(path)}`,
    Update: ({ path }) => `[${style.alteration("updated")}] ${show(path)}`,
    Remove: ({ path }) => `[${style.danger("removed")}] ${show(path)}`,
  });
});
