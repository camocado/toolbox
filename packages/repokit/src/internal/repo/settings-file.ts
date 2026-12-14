/**
 * Reading and writing the settings file, through the Draft.
 */
import { Effect, Option, Path, Schema, Struct } from "effect";
import * as Draft from "@camocado/clikit/Draft";
import * as Json from "@camocado/clikit/Json";
import * as RepoError from "./repo-error.ts";
import * as Settings from "./settings.ts";
import { isObject } from "./json.ts";

/** The file's contents while some settings may still be missing. */
const PartialFile = Settings.File.mapFields(Struct.map(Schema.optionalKey));

/**
 * The settings there are so far: what `init` starts from.
 *
 * @internal
 */
export interface PartialSettings extends Omit<typeof PartialFile.Type, "$schema"> {}

/**
 * The settings file of the Repo at `root`.
 *
 * @internal
 */
export const pathIn = (root: string) =>
  Effect.map(Path.Path, (path) => path.join(root, Settings.FILE));

/** The file's contents, `given` filling in what it lacks, decoded with `schema`; none when there is no file. */
const decoded = Effect.fnUntraced(function* <A, I>(
  root: string,
  schema: Schema.Codec<A, I>,
  given: PartialSettings = {},
) {
  const draft = yield* Draft.Draft;
  const path = yield* pathIn(root);
  if (!(yield* draft.exists(path))) {
    return Option.none<A>();
  }
  const json = yield* Json.read(path);
  return Option.some(
    yield* Schema.decodeUnknownEffect(schema, { errors: "all" })(
      isObject(json) ? { ...given, ...json } : json,
    ).pipe(
      Effect.mapError((error) => new RepoError.InvalidSettings({ path, issue: error.message })),
    ),
  );
});

/**
 * The settings of the Repo at `root`, each one `given` in place of the file's
 * own; none when it isn't set up. One malformed in the file, given or not, or
 * missing and not given, fails with `RepoError.InvalidSettings`.
 *
 * @internal
 */
export const read = (root: string, given?: PartialSettings) =>
  Effect.map(
    decoded(root, Settings.File, given),
    Option.map((file): Settings.Settings => ({ ...Struct.omit(file, ["$schema"]), ...given })),
  );

/**
 * The settings of the Repo at `root` that are set, which may be none. One that
 * is malformed fails with `RepoError.InvalidSettings`.
 *
 * @internal
 */
export const readPartial = (root: string) =>
  Effect.map(
    decoded(root, PartialFile),
    Option.match({
      onNone: (): PartialSettings => ({}),
      onSome: Struct.omit(["$schema"]),
    }),
  );

/** `text` with the list of `values` in it on one line, as a formatter writes a short list. */
const withOnOneLine = (text: string, values: ReadonlyArray<string>) => {
  const parts = values.map((value) => JSON.stringify(value));
  const list = new RegExp(`\\[\\s*${parts.map(RegExp.escape).join("\\s*,\\s*")}\\s*\\]`);
  return text.replace(list, () => `[${parts.join(", ")}]`);
};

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
  const path = yield* pathIn(root);
  const before = (yield* draft.exists(path)) ? yield* draft.readFileString(path) : undefined;
  if (before === undefined) {
    const contents = { $schema: Settings.JSON_SCHEMA, ...settings };
    yield* draft.writeFileString(path, `${JSON.stringify(contents, null, 2)}\n`);
  } else {
    yield* Json.edit(path, (json) => (isObject(json) ? { ...json, ...settings } : json));
  }
  const after = yield* draft.readFileString(path);
  if (after !== before) {
    const lists = [settings.workspaces, settings.tsCompilerCommand, settings.aiDocs];
    yield* draft.writeFileString(path, lists.reduce(withOnOneLine, after));
  }
  return path;
});
