/**
 * The skills a Repo keeps for its agents: where they are, and whether one is
 * there. A skill installed for the user, outside the Repo, isn't seen.
 */
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Draft from "@camocado/clikit/Draft";

/** Where a Repo keeps its skills, from the root, each in a folder of its name. */
const FOLDERS = [".agents/skills", ".claude/skills"];

/**
 * Whether a file, from the root, is in a skill folder: skills are often copied in from elsewhere.
 */
export const isInFolder = (file: string) => FOLDERS.some((folder) => file.startsWith(`${folder}/`));

/** Whether `inside`, a path in a skill folder, is in any of the Repo's; the folder itself for "". */
const isInAny = Effect.fnUntraced(function* (options: {
  readonly root: string;
  readonly inside: string;
}) {
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const found = yield* Effect.findFirst(FOLDERS, (folder) =>
    draft.exists(path.join(options.root, folder, options.inside)),
  );
  return Option.isSome(found);
});

/**
 * Whether the Repo at `root` has a folder for skills.
 */
export const hasFolder = (root: string) => isInAny({ root, inside: "" });

/**
 * Whether the Repo at `root` has the skill `name`. A link left pointing at
 * nothing doesn't count.
 */
export const has = (options: { readonly root: string; readonly name: string }) =>
  isInAny({ root: options.root, inside: `${options.name}/SKILL.md` });
