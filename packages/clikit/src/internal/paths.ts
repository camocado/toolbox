/**
 * Absolute paths as the Draft compares them, and `TestFileSystem` with it, with
 * `/` or `\` between names, so a layer works with the paths its platform's `Path`
 * gives.
 */
import * as PlatformError from "effect/PlatformError";

const isSeparator = (char: string | undefined) => char === "/" || char === "\\";

/**
 * The names in `path`, with an empty one wherever nothing is beside a separator.
 *
 * @internal
 */
export const split = (path: string) => path.split(/[/\\]/);

/** @internal */
export const endsInSeparator = (path: string) => isSeparator(path.at(-1));

/**
 * `path` is inside `dir`.
 *
 * @internal
 */
export const isInside = (options: { readonly dir: string; readonly path: string }) =>
  options.path.length > options.dir.length &&
  options.path.startsWith(options.dir) &&
  isSeparator(options.path[options.dir.length]);

/**
 * `path` is `dir` or inside it.
 *
 * @internal
 */
export const isWithin = (options: { readonly dir: string; readonly path: string }) =>
  options.path === options.dir || isInside(options);

/**
 * The name in `dir` that leads to `path`, which is inside it: `a` for `dir/a/b/c`.
 *
 * @internal
 */
export const nameIn = (options: { readonly dir: string; readonly path: string }) => {
  const relative = options.path.slice(options.dir.length + 1);
  const [name = relative] = split(relative);
  return name;
};

/**
 * `path` is directly in `dir`, not deeper.
 *
 * @internal
 */
export const isChild = (options: { readonly dir: string; readonly path: string }) =>
  isInside(options) && nameIn(options) === options.path.slice(options.dir.length + 1);

/** @internal */
export const withoutTrailingSeparator = (path: string) =>
  path.length > 1 && endsInSeparator(path) ? path.slice(0, -1) : path;

/**
 * Every directory above `path`, nearest first, up to the root.
 *
 * @internal
 */
export const parentsOf = (path: string): ReadonlyArray<string> => {
  // Up to the last separator.
  const [, parent] = /^(.*)[/\\]/s.exec(path) ?? [];
  if (parent === undefined) return [];
  if (parent === "") return path.length > 1 ? [path.slice(0, 1)] : [];
  return [parent, ...parentsOf(parent)];
};

/**
 * The failure for nothing at `path`, as Effect's `FileSystem` reports it.
 *
 * @internal
 */
export const notFound = (options: { readonly method: string; readonly path: string }) =>
  PlatformError.systemError({
    _tag: "NotFound",
    module: "Draft",
    method: options.method,
    pathOrDescriptor: options.path,
  });
