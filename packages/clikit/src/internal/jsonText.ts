/**
 * Changing a value in JSON text by replacing only the text of what changed, so
 * comments, layout and the place of every other key stay. `parse` reads the
 * value; the rest takes text that is known to parse, and finds where each value
 * is in it.
 */
import * as Array from "effect/Array";
import * as Option from "effect/Option";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as String from "effect/String";
import * as Jsonc from "effect/encoding/Jsonc";

interface Span {
  readonly start: number;
  readonly end: number;
}

interface Member extends Span {
  readonly key: string;
  /** The text between the key and its value, such as `: `. */
  readonly colon: string;
  readonly value: Node;
  /** Where the comma after it is, if there is one. */
  readonly comma: number | undefined;
}

interface Node extends Span {
  /** An object's members, in the order they are written; none for any other value. */
  readonly members: ReadonlyArray<Member> | undefined;
}

/** A replacement of `start` to `end` with `text`. */
interface Splice extends Span {
  readonly text: string;
}

/** How a JSON file is written. */
interface Layout {
  /** One level of indent; empty for a file on one line. */
  readonly indent: string;
  readonly newline: "\n" | "\r\n";
}

/** @internal */
export const isObject = (json: Schema.Json | undefined): json is Schema.JsonObject =>
  typeof json === "object" && json !== null && !Array.isArray(json);

/** Whitespace and comments, from wherever `lastIndex` is. */
const TRIVIA = /(?:\s|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/)*/y;
const STRING = /"(?:[^"\\]|\\.)*"/y;
const BLANKS = /[ \t]*/y;
const SCALAR = /[^\s,\]}/]+/y;
/** What is left of a line, when it is only a comment. */
const REST_OF_LINE = /[ \t]*(?:\/\/[^\r\n]*|\/\*[^\r\n]*?\*\/)?[ \t]*(?=\r?\n)/y;

const endOf = (pattern: RegExp, text: string, at: number) => {
  pattern.lastIndex = at;
  return pattern.test(text) ? pattern.lastIndex : at;
};

const nodeAt = (text: string, start: number): Node => {
  const skip = (at: number) => endOf(TRIVIA, text, at);
  if (text[start] === '"') {
    return { start, end: endOf(STRING, text, start), members: undefined };
  }
  if (text[start] === "{") {
    const members: Array<Member> = [];
    let at = skip(start + 1);
    while (text[at] === '"') {
      const keyEnd = endOf(STRING, text, at);
      const value = nodeAt(text, skip(skip(keyEnd) + 1));
      const next = skip(value.end);
      const comma = text[next] === "," ? next : undefined;
      members.push({
        start: at,
        end: value.end,
        // oxlint-disable-next-line no-restricted-properties -- `text` has already parsed, so a key in it can't fail to, and decoding would add an error that can't happen
        key: JSON.parse(text.slice(at, keyEnd)),
        colon: text.slice(keyEnd, value.start),
        value,
        comma,
      });
      at = comma === undefined ? next : skip(comma + 1);
    }
    return { start, end: at + 1, members };
  }
  if (text[start] === "[") {
    let at = skip(start + 1);
    while (text[at] !== "]") {
      at = skip(nodeAt(text, at).end);
      at = text[at] === "," ? skip(at + 1) : at;
    }
    return { start, end: at + 1, members: undefined };
  }
  return { start, end: endOf(SCALAR, text, start), members: undefined };
};

/** A file that holds `{}` or `[]` and nothing else, with no indent to learn from. */
const EMPTY_CONTAINER = /^\s*(\{\s*\}|\[\s*\])\s*$/;

const layoutOf = (text: string): Layout => {
  const learnt = /^([ \t]+)["\]}[{\d\-tfn]/m.exec(text)?.[1];
  const oneLine = !text.trimEnd().includes("\n");
  return {
    newline: text.includes("\r\n") ? "\r\n" : "\n",
    indent: learnt ?? (oneLine && !EMPTY_CONTAINER.test(text) ? "" : "  "),
  };
};

const isScalar = (json: Schema.Json | undefined) => typeof json !== "object" || json === null;

/**
 * `JSON.stringify`, but with an object of one plain value in a list on one line,
 * as tools write a list such as a tsconfig's `references`.
 */
const stringify = (value: Schema.Json, indent: string, at = ""): string => {
  if (indent === "" || isScalar(value)) {
    return JSON.stringify(value);
  }
  const inner = `${at}${indent}`;
  const block = (open: string, entries: ReadonlyArray<string>, close: string) =>
    entries.length === 0
      ? `${open}${close}`
      : `${open}\n${entries.map((entry) => `${inner}${entry}`).join(",\n")}\n${at}${close}`;
  const member = (key: string, held: Schema.Json) =>
    `${JSON.stringify(key)}: ${stringify(held, indent, inner)}`;
  if (isObject(value)) {
    return block(
      "{",
      Object.entries(value).map(([key, held]) => member(key, held)),
      "}",
    );
  }
  const items: ReadonlyArray<Schema.Json> = Array.isArray(value) ? value : [];
  return block(
    "[",
    items.map((item) => {
      const [only, ...others] = isObject(item) ? Object.entries(item) : [];
      return only !== undefined && others.length === 0 && isScalar(only[1])
        ? `{ ${member(...only)} }`
        : stringify(item, indent, inner);
    }),
    "]",
  );
};

/** The whitespace that starts the line `at` is on. */
const indentAt = (text: string, at: number) => {
  const before = text.slice(0, at);
  const line = Option.match(String.lastIndexOf(before, "\n"), {
    onNone: () => before,
    onSome: (newline) => before.slice(newline + 1),
  });
  return /^[ \t]*/.exec(line)?.[0] ?? "";
};

interface Change {
  readonly text: string;
  readonly layout: Layout;
  readonly node: Node;
  readonly before: Schema.Json;
  readonly after: Schema.Json;
}

/**
 * The splice for an object that keeps none of its members: the comments that
 * aren't beside one, then the new members. None without such a comment, since
 * writing the object whole then loses nothing.
 */
const refilled = ({ text, layout, node, after }: Change): ReadonlyArray<Splice> | undefined => {
  let rest = "";
  let at = node.start + 1;
  for (const member of node.members ?? []) {
    rest += text.slice(at, member.start).trimEnd();
    const end = member.comma === undefined ? member.end : member.comma + 1;
    at = endOf(REST_OF_LINE, text, end);
  }
  rest += text.slice(at, node.end - 1).trimEnd();
  if (rest.trim() === "" || !isObject(after)) {
    return undefined;
  }
  const outer = indentAt(text, node.start);
  const inner = `${outer}${layout.indent}`;
  const entries = Object.entries(after).map(
    ([key, value]) =>
      `${layout.newline}${inner}${JSON.stringify(key)}: ${stringify(value, layout.indent).replaceAll("\n", `${layout.newline}${inner}`)}`,
  );
  return [
    {
      start: node.start,
      end: node.end,
      text: `{${rest}${entries.join(",")}${layout.newline}${outer}}`,
    },
  ];
};

const splicesFor = (options: Change): ReadonlyArray<Splice> => {
  const { text, layout, node, before, after } = options;
  if (JSON.stringify(before) === JSON.stringify(after)) {
    return [];
  }
  const render = (value: Schema.Json, at: number) =>
    stringify(value, layout.indent).replaceAll("\n", `${layout.newline}${indentAt(text, at)}`);
  const whole = [{ start: node.start, end: node.end, text: render(after, node.start) }];
  const { members } = node;
  if (members === undefined || !isObject(before) || !isObject(after)) {
    return whole;
  }
  const kept = members.filter(({ key }) => key in after);
  const first = kept[0];
  const last = kept.at(-1);
  const sameOrder =
    Object.keys(before)
      .filter((key) => key in after)
      .join("\0") ===
    Object.keys(after)
      .filter((key) => key in before)
      .join("\0");
  // A key written twice can't be told apart, and keys in a new order have to be written again.
  const writtenTwice = new Set(members.map(({ key }) => key)).size !== members.length;
  if (!sameOrder || writtenTwice) {
    return whole;
  }
  if (first === undefined || last === undefined) {
    return refilled(options) ?? whole;
  }

  const second = members[1];
  const onOwnLines = text.slice(node.start, first.start).includes("\n");
  const separator = onOwnLines
    ? `${layout.newline}${indentAt(text, first.start)}`
    : second === undefined
      ? ""
      : (/^\s*$/.exec(text.slice((members[0]?.comma ?? 0) + 1, second.start))?.[0] ?? " ");
  const colon = /^\s*:\s*$/.test(first.colon) ? first.colon : ": ";
  const written = (key: string, value: Schema.Json) =>
    `${JSON.stringify(key)}${colon}${render(value, first.start)}`;
  /** After a member, its comma and the comment beside it. */
  const afterMember = (member: Member) => {
    const end = member.comma === undefined ? member.end : member.comma + 1;
    return onOwnLines ? endOf(REST_OF_LINE, text, end) : end;
  };

  /** Its whole line when nothing else is on it; otherwise only its text, so what follows stays put. */
  const removalOf = (member: Member): Splice => {
    const end = afterMember(member);
    const before = /\r?\n[ \t]*$/.exec(text.slice(0, member.start));
    return before !== null && /^\r?\n/.test(text.slice(end))
      ? { start: before.index, end, text: "" }
      : { start: member.start, end: endOf(BLANKS, text, end), text: "" };
  };

  const splices: Array<Splice> = [];
  for (const member of members) {
    const { key } = member;
    const next = after[key];
    if (next === undefined) {
      splices.push(removalOf(member));
    } else {
      splices.push(
        ...splicesFor({ ...options, node: member.value, before: before[key] ?? null, after: next }),
      );
    }
  }

  /** The keys to add, under the kept member each follows; under none, those that go first. */
  const added = new Map<Member | undefined, Array<string>>();
  const keys = Object.keys(after);
  const lastKept = Array.findLastIndex(keys, (key) => key in before);
  let previous: Member | undefined;
  for (const [index, key] of keys.entries()) {
    if (key in before) {
      previous = kept.find((member) => member.key === key);
    } else {
      // Past every kept key, so last in the file, wherever the object's own order has number-like keys.
      const follows = Option.exists(lastKept, (kept) => index < kept) ? previous : last;
      added.set(follows, [...(added.get(follows) ?? []), written(key, after[key] ?? null)]);
    }
  }
  for (const [member, entries] of added) {
    if (member === undefined) {
      const text = entries.map((entry) => `${entry},${separator}`).join("");
      splices.push({ start: first.start, end: first.start, text });
    } else if (member === last) {
      if (last.comma === undefined) {
        splices.push({ start: last.end, end: last.end, text: "," });
      }
      const at = afterMember(last);
      splices.push({ start: at, end: at, text: `${separator}${entries.join(`,${separator}`)}` });
    } else {
      const at = afterMember(member);
      splices.push({ start: at, end: at, text: entries.map((e) => `${separator}${e},`).join("") });
    }
  }
  // One that was already trailing, as a tsconfig may have, stays.
  if (last.comma !== undefined && last !== members.at(-1) && !added.has(last)) {
    splices.push({ start: last.comma, end: last.comma + 1, text: "" });
  }
  return splices;
};

/** Every string, comment and comma, so a comma inside the first two isn't taken for one. */
const TOKENS = /"(?:[^"\\]|\\.)*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/|,/g;

/**
 * `text` with a space for each trailing comma: TypeScript allows them in a
 * tsconfig, and Effect's `Jsonc` doesn't.
 */
const withoutTrailingCommas = (text: string) =>
  text.replace(TOKENS, (token, at: number) =>
    token === "," && /^[}\]]/.test(text.slice(endOf(TRIVIA, text, at + 1))) ? " " : token,
  );

/**
 * The value in `text`, which is JSON, with or without comments.
 *
 * @internal
 */
export const parse = (text: string) =>
  Result.flatMap(Jsonc.parse(withoutTrailingCommas(text)), Schema.decodeUnknownResult(Schema.Json));

/**
 * `text` with its value replaced whole, keeping only what is around it.
 *
 * @internal
 */
export const replaced = ({
  text,
  after,
}: {
  readonly text: string;
  readonly after: Schema.Json;
}): string => {
  const node = nodeAt(text, endOf(TRIVIA, text, text.startsWith("\uFEFF") ? 1 : 0));
  const { indent, newline } = layoutOf(text);
  const value = stringify(after, indent).replaceAll("\n", newline);
  return `${text.slice(0, node.start)}${value}${text.slice(node.end)}`;
};

/**
 * `text`, which holds `before`, changed to hold `after`.
 *
 * @internal
 */
export const changed = (options: {
  readonly text: string;
  readonly before: Schema.Json;
  readonly after: Schema.Json;
}): string => {
  const { text } = options;
  const node = nodeAt(text, endOf(TRIVIA, text, text.startsWith("﻿") ? 1 : 0));
  // Stable, so splices at one place stay in the order they were made.
  const splices = splicesFor({ ...options, layout: layoutOf(text), node }).toSorted(
    (a, b) => a.start - b.start,
  );
  let result = "";
  let at = 0;
  for (const splice of splices) {
    result += text.slice(at, splice.start) + splice.text;
    // Never back: an insertion can sit where a removal started.
    at = Math.max(at, splice.end);
  }
  return result + text.slice(at);
};
