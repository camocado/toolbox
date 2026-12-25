/**
 * The rules of `ai-doc check`: each skill the AI docs name is there, and each
 * router links to what is beside it. Where the AI docs are is a convention.
 * Where their links lead is `md check`'s, in `MarkdownLinks.ts`.
 */
import * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PathFilter from "effect/PathFilter";
import * as Draft from "@camocado/clikit/Draft";
import * as Findings from "@camocado/clikit/Findings";
import * as Git from "@camocado/clikit/repo/Git";
import type * as Repo from "@camocado/clikit/repo/Repo";
import * as AiDocsRouter from "./AiDocsRouter.ts";
import * as Folders from "./Folders.ts";
import * as Markdown from "./internal/markdown.ts";
import * as Paths from "./internal/paths.ts";
import * as Members from "./Members.ts";
import * as Skills from "./Skills.ts";

/** The folders AI docs are in, from the root: none to check when none is there. */
const FOLDERS = [Folders.AI_DOCS, Folders.WORK];

/**
 * Where a Repo's AI docs are, from the root: `ai-docs/`, and in `work/` what
 * every area shares and each area's `_ai-docs/`, but not what agents produce
 * there. Each pattern covers what it matches and everything under it.
 */
export const PATTERNS = [
  `${Folders.AI_DOCS}/*`,
  `${Folders.WORK}/*.md`,
  `${Folders.WORK}/${Folders.ADRS}/*`,
  `${Folders.WORK}/*/${Folders.AREA_AI_DOCS}/*`,
];

/**
 * What `check` covered.
 */
export interface Checked {
  /** How many Markdown files it read. */
  readonly checked: number;
}

const aiDocsFilter = PathFilter.select(
  PATTERNS.map((pattern) => PathFilter.include(pattern, { dot: true, subtree: "inherit" })),
);

/** Whether a file, from the root, is in what `PATTERNS` match or under it. */
const isAiDoc = (file: string) => !PathFilter.excludes(aiDocsFilter, file);

/** A Markdown file being checked. */
interface Doc {
  /** Absolute. */
  readonly location: string;
  /** The folder it is in. */
  readonly dir: Repo.Dir;
  readonly text: string;
  readonly pointers: Markdown.Pointers;
}

/** Each skill named is in one of `folders`, absolute. */
const checkSkills = Effect.fnUntraced(function* (options: {
  readonly folders: ReadonlyArray<string>;
  readonly doc: Doc;
}) {
  const { folders, doc } = options;
  const findings = yield* Findings.Findings;
  for (const name of doc.pointers.skills) {
    if (!(yield* Skills.isIn({ folders, name }))) {
      yield* findings.report({
        location: doc.location,
        problem: `names the skill [[${name}]], which doesn't exist`,
        fix: Findings.manual("name a skill that exists, or remove it"),
      });
    }
  }
});

/**
 * A router has one block, of entries alone, which links to every other
 * Markdown file, and every folder, in its folder.
 */
const checkRouter = Effect.fnUntraced(function* (options: {
  readonly doc: Doc;
  /** Every file that counts, from the root. */
  readonly files: ReadonlyArray<string>;
}) {
  const { doc, files } = options;
  const { location, dir, text } = doc;
  const findings = yield* Findings.Findings;
  const path = yield* Path.Path;
  const block = yield* AiDocsRouter.read({ file: location, text });
  if (block._tag !== "Found") {
    // Without a block to read, what it lists is unknown, so nothing it lacks is reported.
    return yield* findings.report({
      location,
      problem: block._tag === "Missing" ? "has no router block" : block.problem,
      fix: Findings.manual(
        `list what is beside it, one entry a line, between ${AiDocsRouter.OPEN} and ${AiDocsRouter.CLOSE}`,
      ),
    });
  }
  for (const line of AiDocsRouter.notEntries(block.inside)) {
    yield* findings.report({
      location,
      problem: `has a line in its router block that isn't an entry: ${line.trim()}`,
      fix: Findings.manual(
        "make it - [name](link): what it holds and when to open it, or move it out of the block",
      ),
    });
  }
  // Only the block's links list what is beside it: a link elsewhere is prose.
  const linked = block.inside.flatMap(({ targets }) => targets);
  const inDir = files
    .filter((file) => Paths.isWithin({ target: file, folder: dir.relative }))
    .map((file) => file.slice(dir.relative.length + 1).split("/"));
  const beside = yield* Effect.forEach(
    inDir,
    Effect.fnUntraced(function* ([first = "", ...deeper]) {
      const target = path.join(dir.absolute, first);
      if (deeper.length > 0) {
        const isLinked = yield* AiDocsRouter.leadsTo({ targets: linked, folder: target });
        return isLinked ? [] : [`./${first}/`];
      }
      return !Markdown.isFile(first) || first === AiDocsRouter.FILE || linked.includes(target)
        ? []
        : [`./${first}`];
    }),
    { concurrency: 1 },
  );
  for (const missing of Array.dedupe(beside.flat())) {
    yield* findings.report({
      location,
      problem: `has no link to ${missing}`,
      fix: Findings.manual("add one, saying what it holds and when to open it"),
    });
  }
});

/**
 * Checks every Markdown file `PATTERNS` cover, and reports what is wrong to
 * `Findings`. It asks git for the files only in a Repo with one of the folders
 * AI docs are in, so another needs no git.
 */
export const check = Effect.fn("AiDocs.check")(function* () {
  const { root, dirOf } = yield* Members.Members;
  const git = yield* Git.Git;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const inRoot = (file: string) => path.join(root, file);
  const anyFolder = yield* Effect.findFirst(FOLDERS, (folder) => draft.exists(inRoot(folder)));
  if (Option.isNone(anyFolder)) {
    return { checked: 0 } satisfies Checked;
  }

  const files = yield* git.files;
  const docs = files.filter(Markdown.isFile).filter(isAiDoc);
  const skillFolders = yield* Skills.folders(root);
  for (const file of docs) {
    const location = inRoot(file);
    const text = yield* draft.readFileString(location);
    const doc: Doc = {
      location,
      dir: dirOf(path.dirname(location)),
      text,
      pointers: Markdown.pointersIn(text),
    };
    // In a Repo with no folder for skills, the names go unchecked.
    if (skillFolders.length > 0) {
      yield* checkSkills({ folders: skillFolders, doc });
    }
    if (path.basename(location) === AiDocsRouter.FILE) {
      yield* checkRouter({ doc, files });
    }
  }
  return { checked: docs.length } satisfies Checked;
});
