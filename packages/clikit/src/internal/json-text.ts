/**
 * Changing a value in JSON text by replacing only the text of what changed, so
 * comments, layout and the place of every other key stay. The text is already
 * known to parse; this finds where each value is in it.
 */
import type { Schema } from "effect";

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

const isObject = (json: Schema.Json | undefined): json is Schema.JsonObject =>
  typeof json === "object" && json !== null && !Array.isArray(json);

/** Whitespace and comments, from wherever `lastIndex` is. */
const TRIVIA = /(?:\s|\/\/[^\r\n]*|\/\*[\s\S]*?\*\/)*/y;
const STRING = /"(?:[^"\\]|\\.)*"/y;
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
const indentAt = (text: string, at: number) =>
  /^[ \t]*/.exec(text.slice(text.lastIndexOf("\n", at - 1) + 1, at))?.[0] ?? "";

const splicesFor = (options: {
  readonly text: string;
  readonly layout: Layout;
  readonly node: Node;
  readonly before: Schema.Json;
  readonly after: Schema.Json;
}): ReadonlyArray<Splice> => {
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
  if (first === undefined || last === undefined || !sameOrder || writtenTwice) {
    return whole;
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

  const splices: Array<Splice> = [];
  for (const member of members) {
    const { key } = member;
    const next = after[key];
    if (next === undefined) {
      const start = onOwnLines ? text.lastIndexOf("\n", member.start - 1) : member.start;
      const ownLine = /^\r?\n?[ \t]*$/.test(text.slice(start, member.start));
      const from = ownLine ? start - (text[start - 1] === "\r" ? 1 : 0) : member.start;
      splices.push({ start: from, end: afterMember(member), text: "" });
    } else {
      splices.push(
        ...splicesFor({ ...options, node: member.value, before: before[key] ?? null, after: next }),
      );
    }
  }

  /** The keys to add, under the kept member each follows; under none, those that go first. */
  const added = new Map<Member | undefined, Array<string>>();
  const keys = Object.keys(after);
  const lastKept = keys.findLastIndex((key) => key in before);
  let previous: Member | undefined;
  for (const [index, key] of keys.entries()) {
    if (key in before) {
      previous = kept.find((member) => member.key === key);
    } else {
      // Past every kept key, so last in the file, wherever the object's own order has number-like keys.
      const follows = index > lastKept ? last : previous;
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
  if (last.comma !== undefined && !added.has(last)) {
    splices.push({ start: last.comma, end: last.comma + 1, text: "" });
  }
  return splices;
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
