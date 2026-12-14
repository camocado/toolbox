/**
 * The Workspace patterns `rk` can manage, and the folder each puts a package in.
 */
import { Effect, Path } from "effect";
import * as Members from "./members.ts";

/** What makes a pattern match more than the folders it spells out. */
const WILDCARD = /[*?[]/;

/** What makes a segment anything but one folder's name. */
const GLOB = /[*?[{(]/;

/**
 * A folder or pattern without the `./` and the `/` a person may write around it.
 *
 * @internal
 */
export const trimmed = (input: string) => input.replace(/^\.\/(?=.)|\/$/g, "");

/**
 * The folder every package `pattern` matches is under, from the root, and the
 * segments after it. The folder is empty for the root itself.
 */
const split = (pattern: string) => {
  const segments = trimmed(pattern).split("/");
  const first = segments.findIndex((segment) => GLOB.test(segment));
  const end = first === -1 ? segments.length : first;
  return { folder: segments.slice(0, end).join("/"), rest: segments.slice(end) };
};

/**
 * The Workspace patterns `rk` can manage, in the workspace file's order: those
 * with a wildcard. One without names a single folder, such as a playground, not
 * a place packages are kept. One that reaches only repokit's own templates is
 * left out too.
 *
 * @internal
 */
export const manageable = Effect.gen(function* () {
  const { root, patterns, inTemplates } = yield* Members.Members;
  const path = yield* Path.Path;
  return (yield* patterns).filter(
    (pattern) => WILDCARD.test(pattern) && !inTemplates(path.join(root, split(pattern).folder)),
  );
});

/**
 * The folders a new package can go in so that one of `patterns` matches it,
 * whatever its name, from the root, each once; `.` for the root itself. A
 * pattern with a wildcard anywhere but its end, such as
 * `plugins/*\/packages/*`, gives none: it doesn't say where one would go.
 *
 * @internal
 */
export const foldersIn = (patterns: ReadonlyArray<string>): ReadonlyArray<string> => [
  ...new Set(
    patterns.flatMap((pattern) => {
      const { folder, rest } = split(pattern);
      return /^(\*|\*\*|\*\*\/\*)$/.test(rest.join("/")) ? [folder === "" ? "." : folder] : [];
    }),
  ),
];
