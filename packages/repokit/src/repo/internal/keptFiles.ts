/**
 * The files the checks of a Repo's Markdown read: those git doesn't ignore,
 * and which of them are Markdown or skills.
 */
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Draft from "@camocado/clikit/Draft";

/**
 * Where a Repo keeps its skills, from the root, each in a folder of its name.
 *
 * @internal
 */
export const SKILL_FOLDERS = [".agents/skills", ".claude/skills"];

/**
 * The skill rk writes into a Repo, by its name.
 *
 * @internal
 */
export const TOOLBOX_SKILL = "camocado-toolbox";

/** @internal */
export const isMarkdown = (file: string) => file.endsWith(".md");

/**
 * Each file of `keptFiles`, those git doesn't ignore from the root, that is
 * still there and not in a `node_modules`, sorted.
 *
 * @internal
 */
export const present = Effect.fnUntraced(function* <E, R>(options: {
  /** The Repo's root, absolute. */
  readonly root: string;
  /** Every file in the Repo git doesn't ignore, from the root. */
  readonly keptFiles: Effect.Effect<ReadonlyArray<string>, E, R>;
}) {
  const { root, keptFiles } = options;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  return yield* Effect.filter(
    (yield* keptFiles)
      .filter((file) => !file.split("/").includes("node_modules"))
      // By code point, not locale, so the order is the same on every machine.
      .toSorted(),
    (file) => draft.exists(path.join(root, file)),
    { concurrency: 16 },
  );
});
