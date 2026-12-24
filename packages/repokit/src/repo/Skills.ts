/**
 * The skills a Repo keeps for its agents: where they are, and whether one is
 * there. A skill installed for the user, outside the Repo, isn't seen.
 */
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Draft from "@camocado/clikit/Draft";
import * as Members from "./Members.ts";

/** Where a Repo keeps its skills, from the root, each in a folder of its name. */
const FOLDERS = [".agents/skills", ".claude/skills"];

/**
 * Where a Repo keeps its skills, as a message says it.
 */
export const WHERE = FOLDERS.map((folder) => `${folder}/`).join(" and ");

/**
 * Whether a file, from the root, is in a skill folder: skills are often copied in from elsewhere.
 */
export const isInFolder = (file: string) => FOLDERS.some((folder) => file.startsWith(`${folder}/`));

/** Each folder a Repo at `root` may keep skills in, absolute. */
const foldersAt = (root: string) =>
  Effect.map(Path.Path, (path) => FOLDERS.map((folder) => path.join(root, folder)));

/**
 * The folders for skills the Repo at `root` has, absolute.
 */
export const folders = Effect.fn("Skills.folders")(function* (root: string) {
  const draft = yield* Draft.Draft;
  const all = yield* foldersAt(root);
  return yield* Effect.filter(all, (folder) => draft.exists(folder));
});

/**
 * Whether the skill `name` is in one of `folders`, absolute. A link left
 * pointing at nothing doesn't count.
 */
export const isIn = Effect.fn("Skills.isIn")(function* (options: {
  readonly folders: ReadonlyArray<string>;
  readonly name: string;
}) {
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const found = yield* Effect.findFirst(options.folders, (folder) =>
    draft.exists(path.join(folder, options.name, "SKILL.md")),
  );
  return Option.isSome(found);
});

/**
 * Whether the Repo has the skill `name`.
 */
export const has = Effect.fn("Skills.has")(function* (name: string) {
  const { root } = yield* Members.Members;
  return yield* isIn({ folders: yield* foldersAt(root), name });
});
