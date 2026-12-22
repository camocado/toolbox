/**
 * The `camocado-toolbox` skill, which tells agents where the Usage docs of the
 * installed `@camocado/*` packages are. repokit ships it as a template, `init`
 * writes it to the Repo's `.agents/skills/`, and `skill check` keeps it as the
 * template has it. rk makes no link to it, and writes into no `CLAUDE.md` or
 * `AGENTS.md` (ADR-0010).
 */
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Draft from "@camocado/clikit/Draft";
import * as Findings from "@camocado/clikit/Findings";
import * as KeptFiles from "./internal/keptFiles.ts";
import { keepFile } from "./internal/keepFile.ts";
import * as Members from "./Members.ts";

/** The skill's name, and its folder's. */
export const NAME = "camocado-toolbox";

/** Where rk writes skills, from the root. */
export const WRITTEN_TO = KeptFiles.AGENTS_SKILLS;

/** Where Claude Code reads a Repo's skills, from the root. */
export const CLAUDE_FOLDER = KeptFiles.CLAUDE_SKILLS;

/** The skill's file, from a folder of skills. */
const FILE = `${NAME}/SKILL.md`;

/** The skill's file in the Repo at `root`, absolute. */
export const pathIn = (root: string) =>
  Effect.map(Path.Path, (path) => path.join(root, WRITTEN_TO, FILE));

/** The skill as repokit ships it. */
const template = Effect.gen(function* () {
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const { templatesDir } = yield* Members.Members;
  return yield* draft.readFileString(path.join(templatesDir, "skills", FILE));
});

/**
 * Where `file` is once every symlink on the way to it is followed, whether or
 * not anything is there yet: a link may lead to a skill still to be written.
 */
const realLocation = (
  file: string,
): Effect.Effect<string, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    return yield* fs.realPath(file).pipe(
      Effect.catchIf(
        ({ reason }) => reason._tag === "NotFound",
        Effect.fnUntraced(function* () {
          const folder = yield* realLocation(path.dirname(file));
          // It fails on what is no link, there or not.
          const link = yield* Effect.option(fs.readLink(file));
          return yield* Option.match(link, {
            onNone: () => Effect.succeed(path.join(folder, path.basename(file))),
            onSome: (to) => realLocation(path.resolve(folder, to)),
          });
        }),
      ),
    );
  });

/**
 * Reports `.claude/skills` when Claude Code wouldn't find the skill rk writes
 * through it. Read from the disk, since the Draft can't tell a symlink from
 * what it leads to, and a copy of the skill isn't the one rk keeps current. A
 * path that can't be followed, such as a link to itself, leads nowhere.
 */
const checkClaude = Effect.fnUntraced(function* (root: string) {
  const findings = yield* Findings.Findings;
  const path = yield* Path.Path;
  const read = yield* Effect.option(realLocation(path.join(root, CLAUDE_FOLDER, FILE)));
  const written = yield* Effect.flatMap(pathIn(root), realLocation);
  if (!Option.contains(read, written)) {
    yield* findings.report({
      location: path.join(root, CLAUDE_FOLDER),
      problem: `doesn't lead to ${WRITTEN_TO}/${NAME}, so Claude Code won't see the skill`,
      fix: Findings.manual(
        `make it a symlink to ${WRITTEN_TO}, or, to keep other skills in it, make ${CLAUDE_FOLDER}/${NAME} a symlink to ${WRITTEN_TO}/${NAME}`,
      ),
    });
  }
});

/**
 * Checks that the Repo at `root` has the skill as repokit ships it, which a
 * fix writes, and that `.claude/skills` leads to it, which only a person fixes.
 */
export const check = Effect.fn("ToolboxSkill.check")(function* (root: string) {
  yield* keepFile({
    file: yield* pathIn(root),
    text: yield* template,
    missing: `the Repo has no ${NAME} skill, which tells agents where the docs of @camocado/* packages are`,
    different: `the ${NAME} skill isn't the one this rk writes`,
  });
  yield* checkClaude(root);
});

/** Holds the skill in the Draft as repokit ships it, for the Repo at `root`. */
export const plan = Effect.fn("ToolboxSkill.plan")(function* (root: string) {
  const draft = yield* Draft.Draft;
  const file = yield* pathIn(root);
  const text = yield* template;
  yield* draft.writeFileString(file, text);
});
