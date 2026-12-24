/**
 * Renaming a package in the files git keeps, for a planner that gives one a new name.
 */
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Draft from "@camocado/clikit/Draft";
import * as Git from "@camocado/clikit/repo/Git";
import * as Members from "../Members.ts";
import * as FileKinds from "./fileKinds.ts";

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** `name` where no name character follows it, so renaming @repo/foo leaves @repo/foo-extra alone. */
const wholeName = (name: string) => new RegExp(`${escapeRegExp(name)}(?![\\w-])`, "g");

/**
 * Whether a file, from the root, is another tool's to write: pnpm's lockfile, which the
 * install writes, and skills, which may be held to a hash of what they were copied from.
 */
const isAnotherTools = (file: string) =>
  file.split("/").at(-1) === "pnpm-lock.yaml" || FileKinds.isInSkills(file);

/**
 * Whether a file was text, from what reading it as UTF-8 gave: a NUL is in no text, and
 * U+FFFD stands for bytes that aren't UTF-8, which writing it back would lose.
 */
const isText = (contents: string) => !/[\0\uFFFD]/.test(contents);

/**
 * Holds the package named `from` renamed to `to`, in every text file git keeps but those
 * another tool writes. It reads them all before it holds any.
 *
 * @internal
 */
export const everywhere = Effect.fnUntraced(function* (options: {
  /** Its full name now. It has a scope, or it would match an ordinary word. */
  readonly from: string;
  /** Its full name after. */
  readonly to: string;
}) {
  const { from, to } = options;
  const draft = yield* Draft.Draft;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const git = yield* Git.Git;
  const { root } = yield* Members.Members;
  const name = wholeName(from);
  const renamed = yield* Effect.forEach(
    (yield* git.files).filter((file) => !isAnotherTools(file)),
    Effect.fnUntraced(function* (relative) {
      const file = path.join(root, relative);
      // git lists a symlink, which may lead to a file it doesn't keep, and a repository inside this one.
      if ((yield* fs.lstat(file)).type !== "File") return [];
      const before = yield* draft.readFileString(file);
      const after = before.replace(name, to);
      return after === before || !isText(before) ? [] : [{ file, after }];
    }),
    { concurrency: 16 },
  );
  yield* Effect.forEach(renamed.flat(), ({ file, after }) => draft.writeFileString(file, after), {
    concurrency: 1,
    discard: true,
  });
});
