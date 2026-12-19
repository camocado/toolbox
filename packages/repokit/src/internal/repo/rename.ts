/**
 * Which files `pkg make-public` rewrites a package's name in, across the Repo, and how.
 */

/**
 * Directories a repo-wide rename never enters.
 *
 * @internal
 */
export const REPO_PRUNE: ReadonlySet<string> = new Set([
  "node_modules",
  "dist",
  ".git",
  "coverage",
]);
/** @internal */
export const REPO_EXTENSIONS: ReadonlyArray<string> = [".ts", ".tsx", ".json"];

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/**
 * Not followed by a name character, so renaming @repo/foo leaves @repo/foo-extra alone.
 *
 * @internal
 */
export const inText = (text: string, from: string, to: string) =>
  text.replace(new RegExp(`${escapeRegExp(from)}(?![\\w-])`, "g"), to);
