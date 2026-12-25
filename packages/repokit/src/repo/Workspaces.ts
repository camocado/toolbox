/**
 * Which packages `rk` manages, by convention: every one under `packages/`, at
 * any depth, so a group such as `packages/tooling/oxlint` too. Which are apps:
 * every one under `apps/`. And the folders a new package can go in.
 *
 * Every path here is from the root, with `/`, as a package's `dir.relative` is.
 */
import * as Effect from "effect/Effect";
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

/**
 * The folders under `packages/` a new package can go in, `packages` itself
 * among them, in the workspace file's order: those a Workspace pattern reaches
 * whatever the package's name.
 */
export const newPackageFolders = Effect.gen(function* () {
  const members = yield* Members.Members;
  const patterns = yield* members.patterns;
  return WorkspacePattern.newPackageDirs(patterns).filter(
    (folder) => folder === MANAGED || isUnderManaged(folder),
  );
});
