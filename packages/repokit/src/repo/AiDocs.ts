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
import * as AiDocsRouter from "./AiDocsRouter.ts";
import * as Clean from "./Clean.ts";
import * as KeptFiles from "./internal/keptFiles.ts";
import * as Markdown from "./internal/markdown.ts";
import * as Paths from "./internal/paths.ts";
import * as ToolboxSkill from "./ToolboxSkill.ts";
import * as Workspaces from "./Workspaces.ts";

const { AI_DOCS_FOLDER, AREAS_FOLDER: WORK } = Clean;

/** The folders AI docs are in, from the root: none to check when none is there. */
const FOLDERS = [AI_DOCS_FOLDER, Workspaces.MANAGED, WORK];

/**
 * Where a Repo's AI docs are, from the root: `ai-docs/`, a package's own
 * `ai-docs/`, its Usage docs, at any depth under `packages/`, and in `work/`
 * what every area shares and each area's `_ai-docs/`, but not what agents
 * produce there. Each pattern covers what it matches and everything under it.
 */
export const PATTERNS = [
  `${AI_DOCS_FOLDER}/*`,
  `${Workspaces.MANAGED}/**/${AI_DOCS_FOLDER}/*`,
  `${WORK}/*.md`,
  `${WORK}/_adrs/*`,
  `${WORK}/*/_ai-docs/*`,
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
  /** The folder it is in, absolute. */
  readonly dir: string;
  readonly text: string;
  readonly pointers: Markdown.Pointers;
}

/**
 * Whether a Repo keeps skills in `folder`, absolute. The one rk writes says
 * nothing of where the rest are.
 */
const holdsSkills = Effect.fnUntraced(function* (folder: string) {
  const draft = yield* Draft.Draft;
  return (
    (yield* draft.exists(folder)) &&
    (yield* draft.readDirectory(folder)).some((name) => name !== ToolboxSkill.NAME)
  );
});

/** Each skill named is in one of `folders`, absolute, there or not; unchecked when given none. */
const checkSkills = Effect.fnUntraced(function* (options: {
  readonly folders: ReadonlyArray<string>;
  readonly doc: Doc;
}) {
  const { folders, doc } = options;
  const draft = yield* Draft.Draft;
  const findings = yield* Findings.Findings;
  const path = yield* Path.Path;
  for (const name of folders.length === 0 ? [] : doc.pointers.skills) {
    const found = yield* Effect.findFirst(folders, (folder) =>
      draft.exists(path.join(folder, name, "SKILL.md")),
    );
    if (Option.isNone(found)) {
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
  /** Every file that counts, absolute. */
  readonly files: ReadonlyArray<string>;
}) {
  const { doc, files } = options;
  const { location, dir, text } = doc;
  const findings = yield* Findings.Findings;
  const path = yield* Path.Path;
  const block = AiDocsRouter.read({ path, file: location, text });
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
    .filter((file) => file !== dir && Paths.isWithin({ path, target: file, folder: dir }))
    .map((file) => path.relative(dir, file).split(path.sep));
  const beside = Array.dedupe(
    inDir.flatMap(([first = "", ...deeper]) => {
      const target = path.join(dir, first);
      if (deeper.length > 0) {
        const isLinked = linked.some((to) => AiDocsRouter.leadsTo({ path, to, folder: target }));
        return isLinked ? [] : [`./${first}/`];
      }
      return !KeptFiles.isMarkdown(first) || first === AiDocsRouter.FILE || linked.includes(target)
        ? []
        : [`./${first}`];
    }),
  );
  for (const missing of beside) {
    yield* findings.report({
      location,
      problem: `has no link to ${missing}`,
      fix: Findings.manual("add one, saying what it holds and when to open it"),
    });
  }
});

/**
 * Checks every Markdown file `PATTERNS` cover, and reports what is wrong to
 * `Findings`. `keptFiles` is every file in the Repo git doesn't ignore, from
 * the root; it isn't run in a Repo with none of the folders AI docs are in,
 * which needs no git.
 */
export const check = Effect.fn("AiDocs.check")(function* <E, R>(options: {
  /** The Repo's root, absolute. */
  readonly root: string;
  /** Every file in the Repo git doesn't ignore, from the root. */
  readonly keptFiles: Effect.Effect<ReadonlyArray<string>, E, R>;
}) {
  const { root } = options;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const inRoot = (file: string) => path.join(root, file);
  const anyFolder = yield* Effect.findFirst(FOLDERS, (folder) => draft.exists(inRoot(folder)));
  if (Option.isNone(anyFolder)) {
    return { checked: 0 } satisfies Checked;
  }

  const files = yield* KeptFiles.present(options);
  const docs = files.filter(KeptFiles.isMarkdown).filter(isAiDoc);
  const skillFolders = KeptFiles.SKILL_FOLDERS.map(inRoot);
  const anySkills = yield* Effect.findFirst(skillFolders, holdsSkills);
  const folders = Option.isSome(anySkills) ? skillFolders : [];
  for (const file of docs) {
    const location = inRoot(file);
    const text = yield* draft.readFileString(location);
    const doc: Doc = {
      location,
      dir: path.dirname(location),
      text,
      pointers: Markdown.pointersIn(text),
    };
    yield* checkSkills({ folders, doc });
    if (path.basename(location) === AiDocsRouter.FILE) {
      yield* checkRouter({ doc, files: files.map(inRoot) });
    }
  }
  return { checked: docs.length } satisfies Checked;
});
