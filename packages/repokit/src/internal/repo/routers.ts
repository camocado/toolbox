/**
 * Routers, the `ROUTER.md` of a folder of AI docs: one structure, which every
 * command that writes or changes a router does here. Under its title a router
 * says in a line or two what its folder is; its `## Description` says what
 * the folder is for, which is the operator's to rewrite or expand; and its
 * `## Router` lists what is in the folder, one entry for each thing, a list
 * item that links to it and says what it holds and when to open it.
 *
 * An entry is found by where its links lead, however they are written, and a
 * new one goes after the last entry that links to a router, or else after the
 * last entry, or else under `## Router`. What a person wrote around the
 * entries is kept as it is, and a router without the two sections, written by
 * hand, still takes entries.
 */
import * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Draft from "@camocado/clikit/Draft";
import * as Markdown from "./markdown.ts";

/**
 * The name of a folder's router.
 *
 * @internal
 */
export const ROUTER = "ROUTER.md";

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
  return to === folder || (to.startsWith(`${folder}${path.sep}`) && path.basename(to) === ROUTER);
};

/** The heading of a router's description. */
const DESCRIPTION = "## Description";

/** The heading of a router's entries. */
const ENTRIES = "## Router";

/**
 * The text of a new router: its title; `intro`, what its folder is, which rk
 * knows; its description, what the folder is for, as far as rk knows it, and a
 * hint, to the person who will rewrite or expand it, as an HTML comment, which
 * no link reader takes for a link; and its entries.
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
    ...(entries.length === 0 ? [] : [entries.join("\n")]),
  ].join("\n\n")}\n`;
};

/** Whether `line` is an entry: a list item. */
const isEntry = (line: string) => line.startsWith("- ");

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
  isEntry(line) && targetsOf(router, line).some((to) => leadsTo({ path: router.path, to, folder }));

/**
 * What to do with an entry the router already has for the folder: keep it, as
 * a person may have written it, or replace it with the new one.
 */
type Existing = "kept" | "replaced";

/** The router's text with `entry` for `folder`, by `existing` when it has one. */
const withEntry = (
  router: Router,
  options: { readonly folder: string; readonly entry: string; readonly existing: Existing },
) => {
  const { folder, entry, existing } = options;
  const lines = router.text.trimEnd().split("\n");
  const found = Array.findFirstIndex(lines, (line) => isEntryFor(router, line, folder));
  if (Option.isSome(found)) {
    return existing === "kept" ? router.text : `${lines.with(found.value, entry).join("\n")}\n`;
  }
  const after = Array.findLastIndex(
    lines,
    (line) =>
      isEntry(line) && targetsOf(router, line).some((to) => router.path.basename(to) === ROUTER),
  ).pipe(Option.orElse(() => Array.findLastIndex(lines, isEntry)));
  return Option.match(after, {
    onNone: () =>
      Option.match(
        Array.findFirstIndex(lines, (line) => line.trimEnd() === ENTRIES),
        {
          onNone: () =>
            router.text.trim() === "" ? `${entry}\n` : `${lines.join("\n")}\n\n${entry}\n`,
          onSome: (at) => `${lines.toSpliced(at + 1, 0, "", entry).join("\n")}\n`,
        },
      ),
    onSome: (at) => `${lines.toSpliced(at + 1, 0, entry).join("\n")}\n`,
  });
};

/**
 * Holds in the Draft the router `file`, absolute, with `entry` for `folder`,
 * absolute: a new one when it has none, and one it has kept or replaced by
 * `existing`. A router that isn't there is created from `whenMissing`.
 *
 * @internal
 */
export const addEntry = Effect.fn("Routers.addEntry")(function* (options: {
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
 * Holds in the Draft the router `file`, absolute, without its entries for
 * `folder`, absolute. A router that isn't there is left so.
 *
 * @internal
 */
export const removeEntry = Effect.fn("Routers.removeEntry")(function* (options: {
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
  const kept = text
    .split("\n")
    .filter((line) => !isEntryFor(router, line, folder))
    .join("\n");
  if (kept !== text) {
    yield* draft.writeFileString(file, kept);
  }
});
