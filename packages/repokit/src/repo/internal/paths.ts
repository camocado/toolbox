/**
 * How a path is written with `/` on every platform, and whether one is inside another.
 */
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";

/**
 * A path as the platform writes it, with `/` between names instead, as git and
 * config files write one.
 *
 * @internal
 */
export const toPosix = (written: string) =>
  Effect.map(Path.Path, ({ sep }) => written.split(sep).join("/"));

/** A path, and the folder it may be in, both written from one place. */
interface Within {
  readonly target: string;
  readonly folder: string;
}

/**
 * Whether `target` is `folder` or inside it, each from the root with `/` between names.
 * `folder` can't be the root itself: that is `.`, which no path in it starts with.
 *
 * @internal
 */
export const isWithin = ({ target, folder }: Within) =>
  target === folder || target.startsWith(`${folder}/`);

/**
 * Whether `target` is `folder` or inside it, each absolute, as the platform writes one.
 *
 * @internal
 */
export const isWithinAbsolute = ({ target, folder }: Within) =>
  Effect.map(
    Effect.all({ target: toPosix(target), folder: toPosix(folder) }, { concurrency: 1 }),
    isWithin,
  );
