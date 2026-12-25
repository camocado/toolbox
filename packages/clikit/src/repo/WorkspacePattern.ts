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

/**
 * The first of `patterns` that keeps a package in `dir` out of the Repo, as it
 * is written; none when none does.
 *
 * **Details**
 *
 * It keeps the package out whatever other patterns match it, and wherever in
 * the list it is, as pnpm has it.
 *
 * **Example** (A new package the Repo would leave out)
 *
 * ```ts
 * import * as WorkspacePattern from "@camocado/clikit/repo/WorkspacePattern"
 *
 * const patterns = ["packages/*", "!packages/old-*"]
 * const pattern = WorkspacePattern.excluding({ patterns, dir: { relative: "packages/old-api" } })
 * // => Option.some("!packages/old-*")
 * ```
 *
 * @category getters
 * @since 1.0.0
 */
export const excluding = (options: {
  /** The patterns, as the Repo writes them. */
  readonly patterns: ReadonlyArray<string>;
  /** The folder, by its path from the root: a package's `dir` does. */
  readonly dir: { readonly relative: string };
}): Option.Option<string> =>
  Array.findFirst(options.patterns, (written) =>
    Option.exists(excluded(written), (pattern) => matches({ pattern, dir: options.dir })),
  );

/** Each pattern that one with braces, such as `{apps,libs}/*`, stands for. */
const withoutBraces = (pattern: string): ReadonlyArray<string> => {
  const [braces, inside] = /\{([^{}]*,[^{}]*)\}/.exec(pattern) ?? [];
  return braces === undefined || inside === undefined
    ? [pattern]
    : inside.split(",").flatMap((one) => withoutBraces(pattern.replace(braces, () => one)));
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
 * `packages/*`, gives one, and `{apps,packages}/*` gives both. `packages/widget`
 * has no place for another package, `packages/ui-*` takes only some names, and
 * `packages/*\/*` doesn't say which group.
 *
 * **Gotchas**
 *
 * A pattern that excludes takes no folder out, since it may keep out only some
 * names: once the package has one, ask `excluding`. For a folder a person gives,
 * ask `takesNewPackage`: it may be none of these, and still take a package.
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
    patterns.flatMap(withoutBraces).flatMap((pattern) => {
      if (Option.isSome(excluded(pattern))) return [];
      const [dir, rest] = Array.span(trimmed(pattern).split("/"), (segment) => !GLOB.test(segment));
      if (!ANY_NAME.test(rest.join("/"))) return [];
      return [dir.length === 0 ? "." : dir.join("/")];
    }),
  ),
];

/**
 * Stands for any name: no package can have it, so only a pattern that takes
 * every name matches it. It is as long as npm lets a name be, so a pattern of
 * `?` alone doesn't.
 */
const ANY_PACKAGE = "*".repeat(214);

/**
 * Whether a new package can go in the folder `dir`: one of `patterns` matches
 * it there whatever its name, and none keeps every package there out.
 *
 * **When to use**
 *
 * For a folder a person gives, such as to a flag. To offer some, use
 * `newPackageDirs`.
 *
 * **Details**
 *
 * It takes each folder `newPackageDirs` gives that no pattern excludes, and
 * those a pattern reaches without naming, as `packages/**` does
 * `packages/tooling`.
 *
 * **Example** (A folder to create a package in)
 *
 * ```ts
 * import * as WorkspacePattern from "@camocado/clikit/repo/WorkspacePattern"
 *
 * const patterns = ["packages/**", "!packages/old/*"]
 * const tooling = WorkspacePattern.takesNewPackage({
 *   patterns,
 *   dir: { relative: "packages/tooling" },
 * })
 * // => true
 * const old = WorkspacePattern.takesNewPackage({ patterns, dir: { relative: "packages/old" } })
 * // => false
 * ```
 *
 * @category predicates
 * @since 1.0.0
 */
export const takesNewPackage = (options: {
  /** The patterns, as the Repo writes them. */
  readonly patterns: ReadonlyArray<string>;
  /** The folder, by its path from the root, `.` for the root itself. */
  readonly dir: { readonly relative: string };
}): boolean => {
  const { patterns, dir } = options;
  const anyPackage = {
    relative: dir.relative === "." ? ANY_PACKAGE : `${dir.relative}/${ANY_PACKAGE}`,
  };
  return (
    patterns.some((pattern) => matches({ pattern, dir: anyPackage })) &&
    Option.isNone(excluding({ patterns, dir: anyPackage }))
  );
};
