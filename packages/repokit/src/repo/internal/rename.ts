/**
 * Renaming a package in the files git keeps, for a planner that gives one a new name.
 */
import { isUtf8 } from "node:buffer";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Draft from "@camocado/clikit/Draft";
import * as Git from "@camocado/clikit/repo/Git";
import type * as PackageJson from "@camocado/clikit/repo/PackageJson";
import * as Members from "../Members.ts";
import * as Skills from "../Skills.ts";

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");

/** `name` where no name character follows it, so renaming @repo/foo leaves @repo/foo-extra alone. */
const wholeName = (name: string) => new RegExp(`${escapeRegExp(name)}(?![\\w-])`, "g");

/**
 * Whether a tool writes a file, from the root: the Repo's lockfile, which the install
 * writes, and skills, which may be held to a hash of what they were copied from.
 */
const isWrittenByTool = (file: string) => file === "pnpm-lock.yaml" || Skills.isInFolder(file);

/**
 * Whether a file's bytes are text: a NUL is in none, and reading bytes that aren't UTF-8 as
 * a string loses them, so writing it back would corrupt the file.
 */
const isText = (bytes: Uint8Array) => !bytes.includes(0) && isUtf8(bytes);

/**
 * Holds the package named `from` renamed to `to`, in every text file git keeps but those a
 * tool writes. It reads them all before it holds any.
 *
 * @internal
 */
export const inTextFiles = Effect.fnUntraced(function* (options: {
  /** Its full name now: without a scope, it could match an ordinary word. */
  readonly from: PackageJson.ScopedName;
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
    (yield* git.files).filter((file) => !isWrittenByTool(file)),
    Effect.fnUntraced(function* (relative) {
      const file = path.join(root, relative);
      // git also lists a symlink, which may lead to a file it doesn't keep, and a repository
      // inside this one. The Draft can't tell these, or a file that isn't text: the disk does.
      if ((yield* fs.lstat(file)).type !== "File") return [];
      const before = yield* draft.readFileString(file);
      const after = before.replace(name, to);
      if (after === before) return [];
      const bytes = yield* fs.readFile(file);
      return isText(bytes) ? [{ file, after }] : [];
    }),
    { concurrency: 16 },
  );
  yield* Effect.forEach(renamed.flat(), ({ file, after }) => draft.writeFileString(file, after), {
    concurrency: 1,
    discard: true,
  });
});
