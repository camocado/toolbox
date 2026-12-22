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
import * as Markdown from "./markdown.ts";
import * as RepoError from "./repoError.ts";

/**
 * The name of a folder's router: `+` lists it first in its folder, and
 * lowercase stands it apart from the folder's other docs, which are capital
 * case.
 *
 * @internal
 */
export const FILE = "+router.md";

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

/** A block as it should be, for a message to show. */
const EXAMPLE = [
  OPEN,
  "- [GLOSSARY.md](./GLOSSARY.md): terms used here. Read before naming a concept.",
  "- [guides/](./guides/+router.md): how to do each task. Open before starting one.",
  CLOSE,
].join("\n");

/**
 * Whether `target`, absolute, is `folder`, absolute, or inside it.
 *
 * @internal
 */
export const isWithin = (options: {
  readonly path: Path.Path;
  readonly target: string;
  readonly folder: string;
}) => {
  const { path, target, folder } = options;
  return target === folder || target.startsWith(`${folder}${path.sep}`);
};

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
  return to === folder || (isWithin({ path, target: to, folder }) && path.basename(to) === FILE);
};

/** The heading of a router's description. */
const DESCRIPTION_HEADING = "## Description";

/** The heading the block sits under. */
const ROUTER_HEADING = "## Router";

/**
 * What rk knows of a new router: its title; `intro`, what its folder is; its
 * description, what the folder is for, as far as rk knows it; a hint, to the
 * person who will rewrite or expand it; and the entries it starts with.
 *
 * @internal
 */
export interface Template {
  readonly title: string;
  readonly intro: string;
  /** Paragraphs; none when rk knows nothing of the folder's purpose, so the hint stands alone. */
  readonly description: ReadonlyArray<string>;
  readonly hint: string;
  readonly entries?: ReadonlyArray<string>;
}

/** What a router that starts with no entries shows above its block, until a person deletes it. */
const EMPTY_HINT =
  "An entry, one a line between the markers below: - [GUIDE.md](./GUIDE.md): what it holds and when to open it. Delete this comment once the block has one.";

/**
 * The text of a new router from `template`: the hint is an HTML comment, which
 * no link reader takes for a link, and the block holds its entries. A block
 * with none has an example entry above it, in a comment too.
 *
 * @internal
 */
export const make = (template: Template) => {
  const { title, intro, description, hint, entries = [] } = template;
  return `${[
    `# ${title}`,
    intro,
    DESCRIPTION_HEADING,
    ...description,
    `<!-- ${hint} -->`,
    ROUTER_HEADING,
    ...(entries.length === 0 ? [`<!-- ${EMPTY_HINT} -->`] : []),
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
 *
 * @internal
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
 *
 * @internal
 */
export const read = (options: {
  readonly path: Path.Path;
  readonly file: string;
  readonly text: string;
}): Block => {
  const { path, file, text } = options;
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
      .map((to) => path.resolve(path.dirname(file), to)),
  }));
  return Block.Found({ lines, close, inside });
};

/** An entry: a list item that leads with a link, then says what it holds. */
const ENTRY = /^- \[[^\]]+\]\([^)]+\): \S/;

/**
 * Each line of a block that isn't an entry. A blank line is none: it is only
 * space.
 *
 * @internal
 */
export const notEntries = (inside: ReadonlyArray<Inside>) =>
  inside.map(({ text }) => text).filter((line) => line.trim() !== "" && !ENTRY.test(line));

/** What an entry rk adds for something already in a folder says, which only a person can. */
const UNDESCRIBED =
  "rk listed this when it wrote this router: say what it holds and when to open it.";

/**
 * `link` as a link's destination, percent-encoded, as `ai-doc check` decodes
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
 * The text of a new router `file`, absolute, from `template`, with an entry
 * after its own for each thing already beside it that none of them leads to,
 * so `ai-doc check` passes on it. `adding`, absolute, is a folder an entry is
 * about to be added for, which needs none from here.
 */
const textOfNew = Effect.fnUntraced(function* (file: string, template: Template, adding?: string) {
  const path = yield* Path.Path;
  const own = template.entries ?? [];
  const block = read({ path, file, text: make(template) });
  const linked = block._tag === "Found" ? block.inside.flatMap(({ targets }) => targets) : [];
  const beside = (yield* entriesBeside(path.dirname(file)))
    .filter(({ target }) => target !== adding)
    .filter(
      ({ target }) => !linked.some((to) => to === target || leadsTo({ path, to, folder: target })),
    )
    .map(({ entry }) => entry);
  return make({ ...template, entries: [...own, ...beside] });
});

/**
 * Holds in the Draft a new router `file`, absolute, from `template`, listing
 * what is already beside it too.
 *
 * @internal
 */
export const create = Effect.fn("AiDocsRouter.create")(function* (options: {
  readonly file: string;
  readonly template: Template;
}) {
  const draft = yield* Draft.Draft;
  const text = yield* textOfNew(options.file, options.template);
  yield* draft.writeFileString(options.file, text);
});

/** The router `file`, absolute, read from the Draft, when it is there. */
const readFile = Effect.fnUntraced(function* (file: string) {
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  if (!(yield* draft.exists(file))) {
    return Option.none();
  }
  const text = yield* draft.readFileString(file);
  return Option.some({ text, block: read({ path, file, text }) });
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
 *
 * @internal
 */
export const ensureReadable = Effect.fn("AiDocsRouter.ensureReadable")(function* (file: string) {
  const found = yield* readFile(file);
  if (Option.isSome(found)) {
    yield* refusalFor(file, found.value.block);
  }
});

/**
 * Whether the router `file`, absolute, has a line in its block that leads
 * into `folder`, absolute. A router that isn't there, or whose block can't be
 * read, has none.
 *
 * @internal
 */
export const linksInto = Effect.fn("AiDocsRouter.linksInto")(function* (options: {
  readonly file: string;
  readonly folder: string;
}) {
  const path = yield* Path.Path;
  const found = yield* readFile(options.file);
  if (Option.isNone(found) || found.value.block._tag !== "Found") {
    return false;
  }
  return found.value.block.inside.some(({ targets }) =>
    targets.some((target) => isWithin({ path, target, folder: options.folder })),
  );
});

/**
 * What to do with an entry the router already has for the folder: keep it, as
 * a person may have written it, or replace it with the new one.
 */
type Existing = "kept" | "replaced";

/** The lines of a router whose block is `block`, with `entry` for `folder`, by `existing`. */
const withEntry = (options: {
  readonly path: Path.Path;
  readonly block: Block & { readonly _tag: "Found" };
  readonly folder: string;
  readonly entry: string;
  readonly existing: Existing;
}) => {
  const { path, block, folder, entry, existing } = options;
  const { lines, inside, close } = block;
  // Any line that leads there, even one that isn't a well-formed entry, so no second one is added.
  const found = inside.find(({ targets }) => targets.some((to) => leadsTo({ path, to, folder })));
  if (found !== undefined) {
    return existing === "kept" ? lines : lines.with(found.at, entry);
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
};

/**
 * Holds in the Draft the router `file`, absolute, with `entry` for `folder`,
 * absolute, in its block: a new one when it has none, and one it has kept or
 * replaced by `existing`. A router that isn't there is created from
 * `whenMissing`, listing what is already beside it too. Fails with `RepoError.RouterUnreadable` for one there whose
 * block can't be read.
 *
 * @internal
 */
export const addEntry = Effect.fn("AiDocsRouter.addEntry")(function* (options: {
  readonly file: string;
  readonly whenMissing: Template;
  readonly folder: string;
  readonly entry: string;
  readonly existing: Existing;
}) {
  const { file, whenMissing, ...change } = options;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const found = yield* readFile(file);
  const { text, block } = Option.isSome(found)
    ? found.value
    : // With the entry already in, so a router created for it never shows the example of an empty one.
      yield* textOfNew(
        file,
        { ...whenMissing, entries: [...(whenMissing.entries ?? []), change.entry] },
        change.folder,
      ).pipe(Effect.map((text) => ({ text, block: read({ path, file, text }) })));
  if (block._tag !== "Found") {
    return yield* refusalFor(file, block);
  }
  const edited = withEntry({ path, block, ...change }).join("\n");
  if (Option.isNone(found) || edited !== text) {
    yield* draft.writeFileString(file, edited);
  }
});

/**
 * Holds in the Draft the router `file`, absolute, without the lines in its
 * block that lead to `folder`, absolute. A router that isn't there is left so;
 * one whose block can't be read fails with `RepoError.RouterUnreadable`.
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
  const found = yield* readFile(file);
  if (Option.isNone(found)) {
    return;
  }
  const { text, block } = found.value;
  if (block._tag !== "Found") {
    return yield* refusalFor(file, block);
  }
  const gone = new Set(
    block.inside
      .filter(({ targets }) => targets.some((to) => leadsTo({ path, to, folder })))
      .map(({ at }) => at),
  );
  const kept = block.lines.filter((_, at) => !gone.has(at)).join("\n");
  if (kept !== text) {
    yield* draft.writeFileString(file, kept);
  }
});
