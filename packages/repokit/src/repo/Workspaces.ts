/**
 * Which packages `rk` manages, by convention: every one under `packages/`, at
 * any depth, so a group such as `packages/tooling/oxlint` too. Which are apps:
 * every one under `apps/`. And the folders a new package can go in.
 *
 * Every path here is from the root, with `/`, as a package's `dir.relative` is.
 */
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as WorkspacePattern from "@camocado/clikit/repo/WorkspacePattern";
import * as Members from "./Members.ts";

/**
 * The folder every managed package is under, from the root.
 */
const MANAGED = "packages";

/**
 * Where the managed packages are, as a message says it.
 */
export const WHERE = `${MANAGED}/`;

/**
 * Whether the package at `relative` is under `packages/`, at any depth.
 */
export const isUnderManaged = (relative: string) => relative.startsWith(`${MANAGED}/`);

/** The folder every app is under, from the root. */
const APPS = "apps";

/**
 * Where the managed packages and the apps are, as a message says it.
 */
export const WHERE_WITH_APPS = `${WHERE} or ${APPS}/`;

/**
 * Whether the package at `relative` is under `apps/`, at any depth.
 */
export const isUnderApps = (relative: string) => relative.startsWith(`${APPS}/`);

/** Whether the folder `dir` is one managed packages go in: `packages` or one under it. */
const holdsManaged = (dir: string) => dir === MANAGED || isUnderManaged(dir);

/**
 * The folders under `packages/` to offer for a new package, `packages` itself
 * among them, in the workspace file's order: those a Workspace pattern names,
 * and reaches whatever the package's name.
 */
export const newPackageDirs = Effect.gen(function* () {
  const members = yield* Members.Members;
  const patterns = yield* members.patterns;
  return WorkspacePattern.newPackageDirs(patterns).filter(holdsManaged);
});

/**
 * Stands for any name: no package can have it, so only a pattern that takes every name matches it.
 * As long as npm lets a name be, so none of `?` alone does.
 */
const ANY_NAME = "*".repeat(214);

/**
 * Whether a new package can go in `dir`, one a person gives: it is under
 * `packages/`, and the Repo lists a package there whatever its name. Such a
 * folder may be none of `newPackageDirs`, as `packages/tooling` is for
 * `packages/**`.
 */
export const takesNewPackage = Effect.fn("Workspaces.takesNewPackage")(function* (dir: string) {
  const members = yield* Members.Members;
  const patterns = yield* members.patterns;
  const anyPackage = { relative: `${dir}/${ANY_NAME}` };
  return (
    holdsManaged(dir) &&
    patterns.some((pattern) => WorkspacePattern.matches({ pattern, dir: anyPackage })) &&
    Option.isNone(WorkspacePattern.excluding({ patterns, dir: anyPackage }))
  );
});
