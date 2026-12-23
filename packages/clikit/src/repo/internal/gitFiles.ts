import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Draft from "../../Draft.ts";

/**
 * Compares by code point, the order git itself lists in. `<` goes by UTF-16
 * unit, which puts an emoji before `ｆ`.
 */
const byCodePoint = (a: string, b: string) => {
  let at = 0;
  while (at < a.length && a[at] === b[at]) at += 1;
  return (a.codePointAt(at) ?? -1) - (b.codePointAt(at) ?? -1);
};

/**
 * What `Git.files` gives of the files listed, by git or a test's stand-in for
 * it, each from `root`: those still there as the run has left them, once each,
 * sorted, and none in a `node_modules`.
 *
 * @internal
 */
export const present = Effect.fnUntraced(function* (options: {
  /** The folder the files are listed from, absolute. */
  readonly root: string;
  /** Each file listed, from `root`, separated by `/`. */
  readonly listed: ReadonlyArray<string>;
}) {
  const { root, listed } = options;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const files = [...new Set(listed)].filter((file) => !file.split("/").includes("node_modules"));
  return yield* Effect.filter(
    files.toSorted(byCodePoint),
    (file) => draft.exists(path.join(root, file)),
    { concurrency: 16 },
  );
});
