/**
 * What a Markdown file points at: its links, its images, and the skills it
 * names. Code and HTML comments are never read as any of them.
 *
 * Effect's parser takes inline links only, so a reference link, `[text][ref]`,
 * is text here.
 */
import * as Array from "effect/Array";
import * as Match from "effect/Match";
import type * as Path from "effect/Path";
import type * as Markdown from "effect/ui/html/Markdown";
import * as MarkdownParser from "effect/ui/html/MarkdownParser";
import * as Result from "effect/Result";

/**
 * What a Markdown file points at, each once, in the order first written.
 *
 * @internal
 */
export interface Pointers {
  /** Each link's URL, as written. */
  readonly links: ReadonlyArray<string>;
  /** Each image's URL, as written. */
  readonly images: ReadonlyArray<string>;
  /** Each `name` written `[[name]]`. */
  readonly skills: ReadonlyArray<string>;
}

/**
 * Whether a file is Markdown, by its name.
 *
 * @internal
 */
export const isFile = (file: string) => file.endsWith(".md");

const SKILL_NAME = /\[\[([^[\]]+)\]\]/g;

/** An inline and every inline in it. */
const within = (inline: Markdown.Inline): ReadonlyArray<Markdown.Inline> => [
  inline,
  ...("content" in inline ? inline.content.flatMap(within) : []),
];

/** Every inline in a block, those of the blocks in it included. */
const inlinesOf = (block: Markdown.Block): ReadonlyArray<Markdown.Inline> =>
  Match.valueTags(block, {
    Heading: ({ content }) => content.flatMap(within),
    Paragraph: ({ content }) => content.flatMap(within),
    List: ({ items }) => items.flatMap((item) => item.blocks.flatMap(inlinesOf)),
    Blockquote: ({ blocks }) => blocks.flatMap(inlinesOf),
    Table: ({ headerRow, bodyRows }) =>
      [headerRow, ...bodyRows].flatMap(({ cells }) =>
        cells.flatMap(({ content }) => content.flatMap(within)),
      ),
    Island: ({ blocks }) => blocks.flatMap(inlinesOf),
    CodeBlock: () => [],
    ThematicBreak: () => [],
  });

/**
 * What the Markdown in `text` points at.
 *
 * @internal
 */
export const pointersIn = (text: string): Pointers => {
  // Lenient: it reads what it doesn't support, such as raw HTML, as text.
  const { document } = MarkdownParser.parseMarkdownLenient(text);
  const inlines = document.blocks.flatMap(inlinesOf);
  return {
    links: Array.dedupe(inlines.flatMap((one) => (one._tag === "Link" ? [one.url] : []))),
    images: Array.dedupe(inlines.flatMap((one) => (one._tag === "Image" ? [one.url] : []))),
    skills: Array.dedupe(
      inlines.flatMap((one) =>
        one._tag === "Text"
          ? [...one.value.matchAll(SKILL_NAME)].flatMap(([, name]) => name ?? [])
          : [],
      ),
    ),
  };
};

/**
 * Where `to`, a path as `pathOf` gives it, leads from `file`, absolute: a
 * leading `/` is the Repo's root, as on GitHub and in an editor.
 *
 * @internal
 */
export const targetOf = (options: {
  readonly path: Path.Path;
  /** The Repo's root, absolute. */
  readonly root: string;
  /** The file it is written in, absolute. */
  readonly file: string;
  readonly to: string;
}) => {
  const { path, root, file, to } = options;
  return to.startsWith("/") ? path.join(root, to) : path.resolve(path.dirname(file), to);
};

/**
 * The path a URL leads to, from the file it is in, or from the root when it
 * starts with `/`, less its `?query` and `#heading`; none for one on the web,
 * with any other scheme, or that has no path.
 *
 * @internal
 */
export const pathOf = (url: string): ReadonlyArray<string> => {
  const [written = ""] = url.split(/[?#]/);
  if (written === "" || /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(written)) {
    return [];
  }
  // A `%` that encodes nothing is part of the name.
  return [
    Result.getOrElse(
      Result.try(() => decodeURIComponent(written)),
      () => written,
    ),
  ];
};
