import type * as Path from "effect/Path";

/**
 * Whether `target`, absolute, is `folder`, absolute, or inside it.
 *
 * @internal
 */
export const isWithin = (options: {
  readonly path: Path.Path;
  readonly target: string;
  readonly folder: string;
}) => {
  const { path, target, folder } = options;
  return target === folder || target.startsWith(`${folder}${path.sep}`);
};
