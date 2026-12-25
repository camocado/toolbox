/**
 * The router of a folder of AI docs, its `+router.md`: one structure, which every
 * command that writes, changes or checks a router reads here. Under its title
 * a router says in a line or two what its folder is; its `## Description` says
 * what the folder is for, which is the operator's to rewrite or expand; and
 * its `## Router` holds its block, the list of what is in the folder between
 * `<!-- router -->` and `<!-- /router -->`, one entry for each thing, a list
 * item that links to it and says what it holds and when to open it.
 *
 * The block is all a router is held to, and all a command changes: links
 * elsewhere in it are prose. An entry is found by where its links lead,
 * however they are written, and a new one goes after the last entry that
 * links to a router, or else after the last entry, or else first in the
 * block. A command refuses a router whose block it can't read, before it
 * changes anything, rather than guess where its entries are.
 */
import * as Array from "effect/Array";
import * as Data from "effect/Data";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Draft from "@camocado/clikit/Draft";
import * as Markdown from "./internal/markdown.ts";
import * as Members from "./Members.ts";
import * as Paths from "./internal/paths.ts";
import * as RepoError from "./RepoError.ts";

/**
 * The name of a folder's router: `+` lists it first in its folder, and
 * lowercase stands it apart from the folder's other docs, which are capital
 * case.
 */
export const FILE = "+router.md";

/**
 * The line that opens a router's block.
 */
export const OPEN = "<!-- router -->";

/**
 * The line that closes a router's block.
 */
export const CLOSE = "<!-- /router -->";

/** A block as it should be, for a message to show. */
const EXAMPLE = [
  OPEN,
  "- [GLOSSARY.md](./GLOSSARY.md): terms used here. Read before naming a concept.",
  "- [guides/](./guides/+router.md): how to do each task. Open before starting one.",
  CLOSE,
].join("\n");

/**
 * Whether any of `targets`, absolute, leads to `folder`, absolute: to the
 * folder itself, or to a router in it at any depth.
 */
export const leadsTo = Effect.fn("AiDocsRouter.leadsTo")(function* (options: {
  readonly targets: ReadonlyArray<string>;
  readonly folder: string;
}) {
  const { targets, folder } = options;
  const path = yield* Path.Path;
  if (targets.includes(folder)) {
    return true;
  }
  const routers = targets.filter((to) => path.basename(to) === FILE);
  const inFolder = yield* Effect.findFirst(routers, (target) =>
    Paths.isWithinAbsolute({ target, folder }),
  );
  return Option.isSome(inFolder);
});

/** The heading of a router's description. */
const DESCRIPTION_HEADING = "## Description";

/** The heading the block sits under. */
const ROUTER_HEADING = "## Router";

/**
 * What rk knows of a new router: its title; `intro`, what its folder is; its
 * description, what the folder is for, as far as rk knows it; a hint, to the
 * person who will rewrite or expand it; and the entries it starts with.
 */
export interface Template {
  /** Its `#` heading. */
  readonly title: string;
  /** What its folder is, in a line or two under the title. */
  readonly intro: string;
  /** Paragraphs; none when rk knows nothing of the folder's purpose, so the hint stands alone. */
  readonly description: ReadonlyArray<string>;
  /** What a person should write in the description, in an HTML comment. */
  readonly hint: string;
  /** The lines its block starts with. */
  readonly entries: ReadonlyArray<string>;
}

/**
 * The text of a new router from `template`: the hint is an HTML comment, which
 * no link reader takes for a link, and the block holds its entries.
 */
export const make = (template: Template) => {
  const { title, intro, description, hint, entries } = template;
  return `${[
    `# ${title}`,
    intro,
    DESCRIPTION_HEADING,
    ...description,
    `<!-- ${hint} -->`,
    ROUTER_HEADING,
    [OPEN, ...entries, CLOSE].join("\n"),
  ].join("\n\n")}\n`;
};

/** A line inside a router's block. */
interface Inside {
  /** Its index among the router's lines. */
  readonly at: number;
  readonly text: string;
  /** Where each of its links leads, absolute. */
  readonly targets: ReadonlyArray<string>;
}

/**
 * A router's block, read: the lines of the router, and where the block is in
 * them, with each line inside it; or that it has none, or one that can't be
 * read.
 */
export type Block = Data.TaggedEnum<{
  Found: {
    readonly lines: ReadonlyArray<string>;
    /** The index of the line that closes it. */
    readonly close: number;
    readonly inside: ReadonlyArray<Inside>;
  };
  Missing: {};
  Broken: { readonly problem: string };
}>;
const Block = Data.taggedEnum<Block>();

/** Whether `line` opens or closes a fenced code block. */
const isFence = (line: string) => /^\s*(```|~~~)/.test(line);

/** The indexes of the lines of `lines`, outside any code fence, that are `marker`. */
const markersIn = (lines: ReadonlyArray<string>, marker: string) => {
  let fenced = false;
  return lines.flatMap((line, at) => {
    if (isFence(line)) {
      fenced = !fenced;
      return [];
    }
    return !fenced && line.trim() === marker ? [at] : [];
  });
};

/**
 * The block of the router `file`, absolute, whose text is `text`. A marker in a
 * code fence, as a router showing the format has, is no marker.
 */
export const read = Effect.fn("AiDocsRouter.read")(function* (options: {
  readonly file: string;
  readonly text: string;
}) {
  const { file, text } = options;
  const path = yield* Path.Path;
  const { root } = yield* Members.Members;
  const lines = text.split("\n");
  const opens = markersIn(lines, OPEN);
  const closes = markersIn(lines, CLOSE);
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
  const inside = lines.slice(open + 1, close).map((line, offset) => ({
    at: open + 1 + offset,
    text: line,
    targets: Markdown.pointersIn(line)
      .links.flatMap(Markdown.pathOf)
      .map((to) => Markdown.targetOf({ path, root, file, to })),
  }));
  return Block.Found({ lines, close, inside });
});

/** An entry: a list item that leads with a link, then says what it holds. */
const ENTRY = /^- \[[^\]]+\]\([^)]+\): \S/;

/**
 * Each line of a block that isn't an entry. A blank line is none: it is only
 * space.
 */
export const notEntries = (inside: ReadonlyArray<Inside>) =>
  inside.map(({ text }) => text).filter((line) => line.trim() !== "" && !ENTRY.test(line));

/** What an entry rk adds for something already in a folder says, which only a person can. */
const UNDESCRIBED =
  "rk listed this when it wrote this router: say what it holds and when to open it.";

/**
 * `link` as a link's destination, percent-encoded, as `md check` decodes
 * it: a file's name may have a space or a parenthesis, which would end one.
 */
const destination = (link: string) =>
  encodeURI(link).replace(/[()]/g, (paren) => (paren === "(" ? "%28" : "%29"));

/**
 * An entry for each thing already in `folder`, absolute, that its router
 * must list, as `ai-doc check` holds it to: each Markdown file but the router,
 * and each folder with something in it, by its router when it has one. A dot
 * file or folder is none. `target` is what each leads to, absolute.
 */
const entriesBeside = Effect.fnUntraced(function* (folder: string) {
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  if (!(yield* draft.exists(folder))) {
    return [];
  }
  const entries: Array<{ readonly target: string; readonly entry: string }> = [];
  for (const name of yield* draft.readDirectory(folder)) {
    if (name.startsWith(".") || name === FILE) {
      continue;
    }
    if (name.endsWith(".md")) {
      entries.push({
        target: path.join(folder, name),
        entry: `- [${name}](${destination(`./${name}`)}): ${UNDESCRIBED}`,
      });
      continue;
    }
    // Only a folder can be read as one: a file that isn't Markdown is no entry.
    const inside = yield* Effect.option(draft.readDirectory(path.join(folder, name)));
    if (Option.isSome(inside) && inside.value.length > 0) {
      const link = inside.value.includes(FILE) ? `./${name}/${FILE}` : `./${name}/`;
      entries.push({
        target: path.join(folder, name),
        entry: `- [${name}/](${destination(link)}): ${UNDESCRIBED}`,
      });
    }
  }
  return entries;
});

/**
 * A new router `file`, absolute, from `template`: its text, with an entry
 * after its own for each thing already beside it that none of them leads to,
 * so `ai-doc check` passes on it, and the block in that.
 */
const newRouter = Effect.fnUntraced(function* (file: string, template: Template) {
  const path = yield* Path.Path;
  const block = yield* read({ file, text: make(template) });
  const linked = block._tag === "Found" ? block.inside.flatMap(({ targets }) => targets) : [];
  const beside = yield* entriesBeside(path.dirname(file));
  const unlinked = yield* Effect.filter(beside, ({ target }) =>
    Effect.map(leadsTo({ targets: linked, folder: target }), (isLinked) => !isLinked),
  );
  const entries = [...template.entries, ...unlinked.map(({ entry }) => entry)];
  const text = make({ ...template, entries });
  return { text, block: yield* read({ file, text }) };
});

/** The router `file`, absolute, read from the Draft, when it is there. */
const readFile = Effect.fnUntraced(function* (file: string) {
  const draft = yield* Draft.Draft;
  if (!(yield* draft.exists(file))) {
    return Option.none();
  }
  const text = yield* draft.readFileString(file);
  return Option.some({ text, block: yield* read({ file, text }) });
});

/** The refusal for the router `file`, whose block is `block`, unless it was found. */
const refusalFor = (file: string, block: Block) =>
  block._tag === "Found"
    ? Effect.void
    : Effect.fail(
        RepoError.RouterUnreadable.make({
          file,
          problem: block._tag === "Missing" ? "has no router block" : block.problem,
          example: EXAMPLE,
        }),
      );

/**
 * Fails with `RepoError.RouterUnreadable` when the router `file`, absolute, is
 * there and has no block that can be read. A planner runs it on each router it
 * will change before it holds anything.
 */
export const ensureReadable = Effect.fn("AiDocsRouter.ensureReadable")(function* (file: string) {
  const found = yield* readFile(file);
  if (Option.isSome(found)) {
    yield* refusalFor(file, found.value.block);
  }
});

/** The lines of a router whose block is `block`, with `entry` for `folder`, in place of any it has. */
const withEntry = Effect.fnUntraced(function* (options: {
  readonly block: Block & { readonly _tag: "Found" };
  readonly folder: string;
  readonly entry: string;
}) {
  const { block, folder, entry } = options;
  const { lines, inside, close } = block;
  const path = yield* Path.Path;
  // Any line that leads there, even one that isn't a well-formed entry, so no second one is added.
  const found = yield* Effect.findFirst(inside, ({ targets }) => leadsTo({ targets, folder }));
  if (Option.isSome(found)) {
    return lines.with(found.value.at, entry);
  }
  const entries = inside.filter(({ text }) => ENTRY.test(text));
  const after = Array.findLast(entries, ({ targets }) =>
    targets.some((to) => path.basename(to) === FILE),
  ).pipe(
    Option.orElse(() => Array.last(entries)),
    Option.map(({ at }) => at + 1),
    Option.getOrElse(() => close),
  );
  return lines.toSpliced(after, 0, entry);
});

/**
 * Holds in the Draft the router `file`, absolute, with `entry` for `folder`,
 * absolute, in its block, in place of one it already has. A router that isn't
 * there is created from `whenMissing`, listing what is already beside it too.
 * Fails with `RepoError.RouterUnreadable` for one there whose block can't be
 * read.
 */
export const addEntry = Effect.fn("AiDocsRouter.addEntry")(function* (options: {
  readonly file: string;
  readonly whenMissing: Template;
  readonly folder: string;
  readonly entry: string;
}) {
  const { file, whenMissing, ...change } = options;
  const draft = yield* Draft.Draft;
  const found = yield* readFile(file);
  const { text, block } = Option.isSome(found)
    ? found.value
    : // With the entry already in, so the folder it is for isn't listed a second time.
      yield* newRouter(file, {
        ...whenMissing,
        entries: [...whenMissing.entries, change.entry],
      });
  if (block._tag !== "Found") {
    return yield* refusalFor(file, block);
  }
  const edited = (yield* withEntry({ block, ...change })).join("\n");
  if (Option.isNone(found) || edited !== text) {
    yield* draft.writeFileString(file, edited);
  }
});

/**
 * Holds in the Draft the router `file`, absolute, without the lines in its
 * block that lead to `folder`, absolute. A router that isn't there is left so;
 * one whose block can't be read fails with `RepoError.RouterUnreadable`.
 */
export const removeEntry = Effect.fn("AiDocsRouter.removeEntry")(function* (options: {
  readonly file: string;
  readonly folder: string;
}) {
  const { file, folder } = options;
  const draft = yield* Draft.Draft;
  const found = yield* readFile(file);
  if (Option.isNone(found)) {
    return;
  }
  const { text, block } = found.value;
  if (block._tag !== "Found") {
    return yield* refusalFor(file, block);
  }
  const gone = yield* Effect.filter(block.inside, ({ targets }) => leadsTo({ targets, folder }));
  const goneAt = new Set(gone.map(({ at }) => at));
  const kept = block.lines.filter((_, at) => !goneAt.has(at)).join("\n");
  if (kept !== text) {
    yield* draft.writeFileString(file, kept);
  }
});
