/**
 * Reading and editing a JSON file through the Draft, with or without comments.
 *
 * An edit parses the file as the run has left it, gives the value to a
 * function, and replaces only the text of what the function changed. Comments,
 * layout and the place of every other key stay as they were. A changed value is
 * written with the file's own indent and line endings. An edit that leaves the
 * value as it was holds nothing. A trailing comma, which a tsconfig may have, is
 * read and kept.
 *
 * Comments go in three cases: those inside an array that changes, those inside
 * an object whose keys change order, and the one beside a key that is removed.
 *
 * @since 1.0.0
 */
import * as Effect from "effect/Effect";
import * as Equal from "effect/Equal";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as CliError from "effect/cli/CliError";
import * as Draft from "./Draft.ts";
import * as JsonEdits from "./internal/jsonEdits.ts";
import * as JsonText from "./internal/jsonText.ts";
import { withoutTrailingSeparator } from "./internal/paths.ts";

const TypeId = "~@camocado/clikit/Json";

/**
 * A file read as JSON that isn't.
 *
 * @category errors
 * @since 1.0.0
 */
export class InvalidJson extends Schema.TaggedError<InvalidJson>(`${TypeId}/InvalidJson`)(
  "InvalidJson",
  {
    /** The file, absolute. */
    path: Schema.String,
    /** What the parser reported. */
    problem: Schema.String,
  },
) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.path} isn't valid JSON: ${this.problem}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** The value in `text`, which is JSON, with or without comments. */
const parse = (path: string, text: string) =>
  Effect.fromResult(JsonText.parse(text)).pipe(
    Effect.mapError((error) => InvalidJson.make({ path, problem: error.message })),
  );

/**
 * The value in the JSON file at `path`, as the run has left it.
 *
 * **Details**
 *
 * Fails with `InvalidJson`, naming the file, when it isn't JSON.
 *
 * @category decoding
 * @since 1.0.0
 */
export const read = Effect.fn("Json.read")(function* (path: string) {
  const draft = yield* Draft.Draft;
  const text = yield* draft.readFileString(path);
  return yield* parse(path, text);
});

/**
 * Edits the JSON file at `path` through the Draft: `f` gets its value as the
 * run has left it, and only the text of what it changed is replaced. Nothing is
 * held when the value comes back as it was.
 *
 * **Example** (Bumping a manifest's version)
 *
 * ```ts
 * import * as Json from "@camocado/clikit/Json"
 *
 * const bump = Json.edit("/repo/package.json", (json) =>
 *   typeof json === "object" && json !== null && !Array.isArray(json)
 *     ? { ...json, version: "1.1.0" }
 *     : json
 * )
 * ```
 *
 * @category editing
 * @since 1.0.0
 */
export const edit = Effect.fn("Json.edit")(function* (
  path: string,
  f: (json: Schema.Json) => Schema.Json,
) {
  const draft = yield* Draft.Draft;
  const text = yield* draft.readFileString(path);
  const json = yield* parse(path, text);
  const next = f(json);
  if (JSON.stringify(next) !== JSON.stringify(json)) {
    const changed = JsonText.changed({ text, before: json, after: next });
    // Read back, so a layout this can't follow costs its formatting and never its value.
    const held = yield* Effect.option(parse(path, changed));
    const asAsked = Option.exists(held, (value) => Equal.equals(value, next));
    yield* draft.writeFileString(
      path,
      asAsked ? changed : JsonText.replaced({ text, after: next }),
    );
    yield* (yield* JsonEdits.RecordEdit)(withoutTrailingSeparator(path));
  }
});
