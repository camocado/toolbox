/**
 * Workspace patterns: the folder patterns a Repo lists its packages with, such
 * as `packages/*`. This says what one excludes, which folders it matches and
 * where a new package can go, from the pattern's text alone: it reads no disk.
 *
 * Every path is from the Repo's root, with `/` between names, as `Repo` gives in
 * a package's `dir.relative`, and `.` for the root itself.
 *
 * @since 1.0.0
 */
import * as Array from "effect/Array";
import * as Glob from "effect/Glob";
import * as Option from "effect/Option";

/**
 * `pattern` without the `./` and the `/` a person may write around it, so two
 * that say the same are the same text.
 *
 * **Details**
 *
 * It keeps the `!` of a pattern that excludes. A folder a person gives, such as
 * to a flag, is trimmed alike, so it can be compared with those from a pattern.
 *
 * **Example** (One pattern, written two ways)
 *
 * ```ts
 * import * as WorkspacePattern from "@camocado/clikit/repo/WorkspacePattern"
 *
 * const pattern = WorkspacePattern.trimmed("./packages/*\/")
 * // => "packages/*"
 * const excluding = WorkspacePattern.trimmed("!./packages/old")
 * // => "!packages/old"
 * ```
 *
 * @category formatting
 * @since 1.0.0
 */
export const trimmed = (pattern: string): string =>
  // `./` alone is the root, and stays `.`.
  pattern.replace(/^(!?)\.\/(?=.)|\/$/g, "$1");

/**
 * What a pattern that excludes keeps out of the Repo, as a pattern of its own;
 * none for a pattern that lists packages.
 *
 * **Example** (The folders a Repo leaves out)
 *
 * ```ts
 * import * as WorkspacePattern from "@camocado/clikit/repo/WorkspacePattern"
 *
 * const old = WorkspacePattern.excluded("!packages/old-*")
 * // => Option.some("packages/old-*")
 * const listed = WorkspacePattern.excluded("packages/*")
 * // => Option.none()
 * ```
 *
 * @category getters
 * @since 1.0.0
 */
export const excluded = (pattern: string): Option.Option<string> =>
  pattern.startsWith("!") ? Option.some(trimmed(pattern.slice(1))) : Option.none();

/**
 * Whether `pattern` matches the folder `dir`, such as a package's.
 *
 * **Details**
 *
 * The pattern may have a `./` or a `/` around it. One that excludes matches no
 * folder: for those it keeps out, ask with what `excluded` gives.
 *
 * **Example** (A package in a group folder)
 *
 * ```ts
 * import * as WorkspacePattern from "@camocado/clikit/repo/WorkspacePattern"
 *
 * const dir = { relative: "packages/tooling/lint" }
 * const direct = WorkspacePattern.matches({ pattern: "packages/*", dir })
 * // => false
 * const deep = WorkspacePattern.matches({ pattern: "./packages/**", dir })
 * // => true
 * ```
 *
 * @category predicates
 * @since 1.0.0
 */
export const matches = (options: {
  /** The pattern, as the Repo writes it. */
  readonly pattern: string;
  /** The folder, by its path from the root: a package's `dir` does. */
  readonly dir: { readonly relative: string };
}): boolean => {
  const { pattern, dir } = options;
  return Option.isNone(excluded(pattern)) && Glob.match(Glob.make(trimmed(pattern)), dir.relative);
};

/** What makes a segment anything but one folder's name. */
const GLOB = /[*?[{(]/;

/** The segments that match a package whatever its name, at one depth or more. */
const ANY_NAME = /^(\*|\*\*|\*\*\/\*)$/;

/**
 * The folders a new package can go in so that one of `patterns` matches it,
 * whatever its name: each once, in the patterns' order, and `.` for the root
 * itself.
 *
 * **Details**
 *
 * Only a pattern that is a plain folder and then `*`, `**` or `**\/*`, such as
 * `packages/*`, gives one. `packages/widget` has no place for another package,
 * `packages/ui-*` takes only some names, and `packages/*\/*` doesn't say which
 * group.
 *
 * **Gotchas**
 *
 * A pattern that excludes is passed over, and takes no folder out: a package in
 * one of these may still be one it keeps out.
 *
 * **Example** (Where to create a package)
 *
 * ```ts
 * import * as WorkspacePattern from "@camocado/clikit/repo/WorkspacePattern"
 *
 * const dirs = WorkspacePattern.newPackageDirs([
 *   "packages/*",
 *   "./packages/tooling/*",
 *   "plugins/*\/packages/*",
 * ])
 * // => ["packages", "packages/tooling"]
 * ```
 *
 * @category getters
 * @since 1.0.0
 */
export const newPackageDirs = (patterns: ReadonlyArray<string>): ReadonlyArray<string> => [
  ...new Set(
    patterns.flatMap((pattern) => {
      if (Option.isSome(excluded(pattern))) return [];
      const [dir, rest] = Array.span(trimmed(pattern).split("/"), (segment) => !GLOB.test(segment));
      if (!ANY_NAME.test(rest.join("/"))) return [];
      return [dir.length === 0 ? "." : dir.join("/")];
    }),
  ),
];
