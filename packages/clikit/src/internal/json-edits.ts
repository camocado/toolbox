/**
 * What edits to a JSON file changed, said for a person: how a check explains a
 * file it found out of date. `Json.edit` records each edit, and
 * `Check.failOnFindings` gives the recorder that keeps them.
 */
import { Context, Effect, Equal, type Schema } from "effect";
import { isObject } from "./json-text.ts";

/**
 * One edit to the file at `path`, or several as one: its value before the
 * first, and after the last.
 *
 * @internal
 */
export interface Edit {
  readonly path: string;
  readonly before: Schema.Json;
  readonly after: Schema.Json;
}

/**
 * Records an edit. Outside `Check.failOnFindings` nothing reads it, so it
 * records nothing.
 *
 * @internal
 */
export const RecordEdit = Context.Reference<(edit: Edit) => Effect.Effect<void>>(
  "@camocado/clikit/internal/json-edits/RecordEdit",
  { defaultValue: () => () => Effect.void },
);

/** The longest value a line shows. */
const LONGEST = 80;

/** `value` as JSON, or `undefined` when it is too long to read in a line. */
const shown = (value: Schema.Json) => {
  const text = JSON.stringify(value);
  return text.length > LONGEST ? undefined : text;
};

/** Where `key` is inside `at`, as code reaches it: `exports["./*"]`, `scripts.build`. */
const inside = (at: string, key: string) =>
  !/^[A-Za-z_$][\w$]*$/.test(key)
    ? `${at}[${JSON.stringify(key)}]`
    : at === ""
      ? key
      : `${at}.${key}`;

const listDifferences = (options: {
  readonly at: string;
  readonly before: ReadonlyArray<Schema.Json>;
  readonly after: ReadonlyArray<Schema.Json>;
}): ReadonlyArray<string> => {
  const { at, before, after } = options;
  const without = (items: ReadonlyArray<Schema.Json>, others: ReadonlyArray<Schema.Json>) =>
    items.filter((item) => !others.some((other) => Equal.equals(item, other)));
  const item = (value: Schema.Json) => shown(value) ?? "an item too long to show";
  const lines = [
    ...without(after, before).map((value) => `${at} is missing ${item(value)}`),
    ...without(before, after).map((value) => `${at} shouldn't have ${item(value)}`),
  ];
  // The same items, in another order or number.
  return lines.length > 0 ? lines : wrong(options);
};

const wrong = ({ at, before, after }: Omit<Edit, "path"> & { readonly at: string }) => {
  const [is, shouldBe] = [shown(before), shown(after)];
  return [
    is === undefined || shouldBe === undefined
      ? `${at} isn't what it should be`
      : `${at} is ${is}; it should be ${shouldBe}`,
  ];
};

/**
 * A line for each difference between two JSON values, each naming where it is.
 * None when they differ only in the order of their keys.
 *
 * @internal
 */
export const differences = ({
  at = "",
  before,
  after,
}: Omit<Edit, "path"> & {
  /** Where the values are in the file; its root when left out. */
  readonly at?: string;
}): ReadonlyArray<string> => {
  if (Equal.equals(before, after)) {
    return [];
  }
  if (Array.isArray(before) && Array.isArray(after)) {
    return listDifferences({ at: at === "" ? "the list" : at, before, after });
  }
  if (!isObject(before) || !isObject(after)) {
    return wrong({ at: at === "" ? "the file" : at, before, after });
  }
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].flatMap((key) => {
    const where = inside(at, key);
    const [was, next] = [before[key], after[key]];
    if (next === undefined) {
      return [`${where} shouldn't be there`];
    }
    if (was === undefined) {
      const value = shown(next);
      return [`${where} is missing${value === undefined ? "" : `; it should be ${value}`}`];
    }
    return differences({ at: where, before: was, after: next });
  });
};
