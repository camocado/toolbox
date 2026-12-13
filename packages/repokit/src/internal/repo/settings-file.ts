/**
 * Reading and writing the settings file, through the Draft.
 */
import { Effect, Option, Path, Schema, Struct } from "effect";
import * as Draft from "@camocado/clikit/Draft";
import * as Json from "@camocado/clikit/Json";
import * as RepoError from "./RepoError.ts";
import * as Settings from "./Settings.ts";
import { isObject } from "./json.ts";

/**
 * The settings there are so far: what `init` starts from.
 *
 * @internal
 */
export const Partial = Settings.Settings.mapFields(Struct.map(Schema.optionalKey));
/**
 * The settings there are so far: what `init` starts from.
 *
 * @internal
 */
export interface Partial extends Schema.Schema.Type<typeof Partial> {}

const fileIn = (root: string) => Effect.map(Path.Path, (path) => path.join(root, Settings.FILE));

/** The file's contents decoded with `schema`; none when there is no file. */
const decoded = Effect.fnUntraced(function* <A, I>(root: string, schema: Schema.Codec<A, I>) {
  const draft = yield* Draft.Draft;
  const path = yield* fileIn(root);
  if (!(yield* draft.exists(path))) {
    return Option.none<A>();
  }
  return Option.some(
    yield* Schema.decodeUnknownEffect(schema, { errors: "all" })(yield* Json.read(path)).pipe(
      Effect.mapError((error) => new RepoError.InvalidSettings({ path, issue: error.message })),
    ),
  );
});

/**
 * The settings of the Repo at `root`; none when it isn't set up. A file with
 * one missing or malformed fails with `RepoError.InvalidSettings`.
 *
 * @internal
 */
export const read = (root: string) => decoded(root, Settings.Settings);

/**
 * The settings of the Repo at `root` that are set, which may be none. One that
 * is malformed fails with `RepoError.InvalidSettings`.
 *
 * @internal
 */
export const readPartial = (root: string) =>
  Effect.map(
    decoded(root, Partial),
    Option.getOrElse((): Partial => ({})),
  );

/**
 * Holds `settings` in the settings file of the Repo at `root`, and returns its
 * path. In a file already there, only what differs changes; a new one also
 * names its JSON Schema.
 *
 * @internal
 */
export const hold = Effect.fn("SettingsFile.hold")(function* (
  root: string,
  settings: Settings.Settings,
) {
  const draft = yield* Draft.Draft;
  const path = yield* fileIn(root);
  if (yield* draft.exists(path)) {
    yield* Json.edit(path, (json) => (isObject(json) ? { ...json, ...settings } : json));
  } else {
    const contents = { $schema: Settings.JSON_SCHEMA, ...settings };
    yield* draft.writeFileString(path, `${JSON.stringify(contents, null, 2)}\n`);
  }
  return path;
});
