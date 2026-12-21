/**
 * The router of a folder of AI docs, its `index.md`: one structure, which every
 * command that writes, changes or checks a router reads here. Under its title
 * a router says in a line or two what its folder is; its `## Description` says
 * what the folder is for, which is the operator's to rewrite or expand; and
 * its `## Router` holds its block, the list of what is in the folder between
 * `<!-- router -->` and `<!-- /router -->`, one entry for each thing, a list
 * item that links to it and says what it holds and when to open it.
 *
 * The block is what is checked and changed: links elsewhere in a router are
 * prose. An entry is found by where its links lead, however they are written,
 * and a new one goes after the last entry that links to a router, or else
 * after the last entry, or else first in the block. What a person wrote
 * around the block is kept as it is.
 */
import * as Array from "effect/Array";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Draft from "@camocado/clikit/Draft";
import * as Markdown from "./markdown.ts";

/**
 * The name of a folder's router: lowercase, so it stands apart from the
 * folder's other docs, which are capital case.
 *
 * @internal
 */
export const FILE = "index.md";

/**
 * The line that opens a router's block.
 *
 * @internal
 */
export const OPEN = "<!-- router -->";

/**
 * The line that closes a router's block.
 *
 * @internal
 */
export const CLOSE = "<!-- /router -->";

/**
 * Whether `to`, absolute, leads to `folder`, absolute: to the folder itself, or
 * to a router in it at any depth.
 *
 * @internal
 */
export const leadsTo = (options: {
  readonly path: Path.Path;
  readonly to: string;
  readonly folder: string;
}) => {
  const { path, to, folder } = options;
  return to === folder || (to.startsWith(`${folder}${path.sep}`) && path.basename(to) === FILE);
};

/** The heading of a router's description. */
const DESCRIPTION = "## Description";

/** The heading of a router's block. */
const ENTRIES = "## Router";

/**
 * The text of a new router: its title; `intro`, what its folder is, which rk
 * knows; its description, what the folder is for, as far as rk knows it, and a
 * hint, to the person who will rewrite or expand it, as an HTML comment, which
 * no link reader takes for a link; and its block, holding `entries`.
 *
 * @internal
 */
export const make = (options: {
  readonly title: string;
  readonly intro: string;
  /** Paragraphs; none when rk knows nothing of the folder's purpose, so the hint stands alone. */
  readonly description: ReadonlyArray<string>;
  readonly hint: string;
  readonly entries?: ReadonlyArray<string>;
}) => {
  const { title, intro, description, hint, entries = [] } = options;
  return `${[
    `# ${title}`,
    intro,
    DESCRIPTION,
    ...description,
    `<!-- ${hint} -->`,
    ENTRIES,
    [OPEN, ...entries, CLOSE].join("\n"),
  ].join("\n\n")}\n`;
};

/**
 * Where a router's block is, by the index of the line of each marker; or that
 * it has none, or one that can't be read.
 *
 * @internal
 */
export type Block = Data.TaggedEnum<{
  Found: { readonly open: number; readonly close: number };
  Missing: {};
  Broken: { readonly problem: string };
}>;
const Block = Data.taggedEnum<Block>();

/** The indexes of the lines of `lines` that are `marker`. */
const linesOf = (lines: ReadonlyArray<string>, marker: string) =>
  lines.flatMap((line, at) => (line.trim() === marker ? [at] : []));

/**
 * Where the block is in a router's `lines`.
 *
 * @internal
 */
export const blockIn = (lines: ReadonlyArray<string>): Block => {
  const opens = linesOf(lines, OPEN);
  const closes = linesOf(lines, CLOSE);
  const [open] = opens;
  const [close] = closes;
  if (open === undefined && close === undefined) {
    return Block.Missing();
  }
  if (opens.length > 1 || closes.length > 1) {
    return Block.Broken({ problem: "has more than one router block" });
  }
  if (open === undefined || close === undefined || close < open) {
    return Block.Broken({
      problem: `has a router block without both ${OPEN} and, after it, ${CLOSE}`,
    });
  }
  return Block.Found({ open, close });
};

/** An entry: a list item that leads with a link, then says what it holds. */
const ENTRY = /^- \[[^\]]+\]\([^)]+\): \S/;

/**
 * Each line in a router's block, `inside`, that isn't an entry. A blank line is
 * none: it is only space.
 *
 * @internal
 */
export const notEntries = (inside: ReadonlyArray<string>) =>
  inside.filter((line) => line.trim() !== "" && !ENTRY.test(line));

/** A router being changed: where it is, and its text. */
interface Router {
  readonly path: Path.Path;
  /** Absolute. */
  readonly file: string;
  readonly text: string;
}

/** Where each link in `line` of `router` leads, absolute. */
const targetsOf = (router: Router, line: string) =>
  Markdown.pointersIn(line)
    .links.flatMap(Markdown.pathOf)
    .map((to) => router.path.resolve(router.path.dirname(router.file), to));

/** Whether `line` of `router` is an entry for `folder`, absolute. */
const isEntryFor = (router: Router, line: string, folder: string) =>
  ENTRY.test(line) &&
  targetsOf(router, line).some((to) => leadsTo({ path: router.path, to, folder }));

/**
 * What to do with an entry the router already has for the folder: keep it, as
 * a person may have written it, or replace it with the new one.
 */
type Existing = "kept" | "replaced";

/**
 * The router's text with `entry` for `folder`, by `existing` when it has one.
 * A router with no block gains one, at its end, under `## Router`; one with a
 * block that can't be read is left as it is, for `ai-doc check` to report.
 */
const withEntry = (
  router: Router,
  options: { readonly folder: string; readonly entry: string; readonly existing: Existing },
) => {
  const { folder, entry, existing } = options;
  const lines = router.text.trimEnd().split("\n");
  return Block.$match(blockIn(lines), {
    Broken: () => router.text,
    Missing: () =>
      `${router.text.trim() === "" ? "" : `${lines.join("\n")}\n\n`}${ENTRIES}\n\n${OPEN}\n${entry}\n${CLOSE}\n`,
    Found: ({ open, close }) => {
      const inside = (at: number) => at > open && at < close;
      const found = Array.findFirstIndex(
        lines,
        (line, at) => inside(at) && isEntryFor(router, line, folder),
      );
      if (Option.isSome(found)) {
        return existing === "kept" ? router.text : `${lines.with(found.value, entry).join("\n")}\n`;
      }
      const isEntryAt = (line: string, at: number) => inside(at) && ENTRY.test(line);
      const after = Array.findLastIndex(
        lines,
        (line, at) =>
          isEntryAt(line, at) &&
          targetsOf(router, line).some((to) => router.path.basename(to) === FILE),
      ).pipe(
        Option.orElse(() => Array.findLastIndex(lines, isEntryAt)),
        Option.getOrElse(() => open),
      );
      return `${lines.toSpliced(after + 1, 0, entry).join("\n")}\n`;
    },
  });
};

/**
 * Holds in the Draft the router `file`, absolute, with `entry` for `folder`,
 * absolute, in its block: a new one when it has none, and one it has kept or
 * replaced by `existing`. A router that isn't there is created from
 * `whenMissing`.
 *
 * @internal
 */
export const addEntry = Effect.fn("AiDocsRouter.addEntry")(function* (options: {
  readonly file: string;
  readonly whenMissing: string;
  readonly folder: string;
  readonly entry: string;
  readonly existing: Existing;
}) {
  const { file, whenMissing, ...change } = options;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const exists = yield* draft.exists(file);
  const text = exists ? yield* draft.readFileString(file) : whenMissing;
  const edited = withEntry({ path, file, text }, change);
  if (!exists || edited !== text) {
    yield* draft.writeFileString(file, edited);
  }
});

/**
 * Holds in the Draft the router `file`, absolute, without the entries in its
 * block for `folder`, absolute. A router that isn't there, or has no block it
 * can read, is left so.
 *
 * @internal
 */
export const removeEntry = Effect.fn("AiDocsRouter.removeEntry")(function* (options: {
  readonly file: string;
  readonly folder: string;
}) {
  const { file, folder } = options;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  if (!(yield* draft.exists(file))) {
    return;
  }
  const text = yield* draft.readFileString(file);
  const router = { path, file, text };
  const lines = text.split("\n");
  const block = blockIn(lines);
  if (block._tag !== "Found") {
    return;
  }
  const kept = lines
    .filter(
      (line, at) => !(at > block.open && at < block.close && isEntryFor(router, line, folder)),
    )
    .join("\n");
  if (kept !== text) {
    yield* draft.writeFileString(file, kept);
  }
});
