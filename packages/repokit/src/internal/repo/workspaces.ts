/**
 * Which packages `rk` manages, by convention: every one under `packages/`, at
 * any depth, so a group such as `packages/tooling/oxlint` too. Which are apps:
 * every one under `apps/`. And the folders a new package can go in.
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
 * The folder every managed package is under, from the root.
 *
 * @internal
 */
export const MANAGED = "packages";

/**
 * Where the managed packages are, as a message says it.
 *
 * @internal
 */
export const WHERE = `${MANAGED}/`;

/**
 * Whether the package in `dir` is under `packages/`. Its kind is the
 * caller's to check: a template there isn't managed.
 *
 * @internal
 */
export const isUnderManaged = (options: {
  readonly root: string;
  readonly dir: string;
  readonly path: Pick<Path.Path, "relative" | "sep">;
}) => isBelow({ ...options, folder: MANAGED });

/** The folder every app is under, from the root. */
const APPS = "apps";

/**
 * Where the managed packages and the apps are, as a message says it.
 *
 * @internal
 */
export const WHERE_WITH_APPS = `${WHERE} or ${APPS}/`;

/**
 * Whether the package in `dir` is under `apps/`, at any depth.
 *
 * @internal
 */
export const isUnderApps = (options: {
  readonly root: string;
  readonly dir: string;
  readonly path: Pick<Path.Path, "relative" | "sep">;
}) => isBelow({ ...options, folder: APPS });

/** Whether `dir` is below `folder`, one of the root's. */
const isBelow = (options: {
  readonly root: string;
  readonly dir: string;
  readonly path: Pick<Path.Path, "relative" | "sep">;
  readonly folder: string;
}) => {
  const { root, dir, path, folder } = options;
  const segments = path.relative(root, dir).split(path.sep);
  return segments[0] === folder && segments.length > 1;
};

/**
 * The folders under `packages/` a new package can go in, from the root, in
 * the workspace file's order: those a Workspace pattern with a wildcard at its
 * end reaches, whatever the package's name. One that reaches only repokit's
 * own templates is left out.
 *
 * @internal
 */
export const newPackageFolders = Effect.gen(function* () {
  const { root, patterns, inTemplates } = yield* Members.Members;
  const path = yield* Path.Path;
  const usable = (yield* patterns).filter(
    (pattern) => WILDCARD.test(pattern) && !inTemplates(path.join(root, split(pattern).folder)),
  );
  return foldersIn(usable).filter((folder) => folder.split("/")[0] === MANAGED);
});

/**
 * The folders a new package can go in so that one of `patterns` matches it,
 * whatever its name, from the root, each once; `.` for the root itself. A
 * pattern with a wildcard anywhere but its end, such as
 * `plugins/*\/packages/*`, gives none: it doesn't say where one would go.
 *
 */
const foldersIn = (patterns: ReadonlyArray<string>): ReadonlyArray<string> => [
  ...new Set(
    patterns.flatMap((pattern) => {
      const { folder, rest } = split(pattern);
      return /^(\*|\*\*|\*\*\/\*)$/.test(rest.join("/")) ? [folder === "" ? "." : folder] : [];
    }),
  ),
];
