/**
 * Reading and writing the settings file, through the Draft.
 */
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Struct from "effect/Struct";
import * as Draft from "@camocado/clikit/Draft";
import * as Json from "@camocado/clikit/Json";
import * as RepoError from "./repoError.ts";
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
  return yield* Schema.decodeUnknownEffect(schema, { errors: "all" })(
    isObject(json) ? { ...given, ...json } : json,
  ).pipe(
    Effect.mapError((error) => RepoError.InvalidSettings.make({ path, issue: error.message })),
    Effect.asSome,
  );
});

/**
 * The settings of the Repo at `root`, each one `given` in place of the file's
 * own; none when it isn't set up. One malformed in the file, given or not, or
 * missing and not given, fails with `RepoError.InvalidSettings`.
 *
 * @internal
 */
export const read = ({
  root,
  given,
}: {
  readonly root: string;
  readonly given?: PartialSettings | undefined;
}) =>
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
  if (!(yield* draft.exists(path))) {
    const contents = { $schema: Settings.JSON_SCHEMA, ...settings };
    yield* draft.writeFileString(path, `${JSON.stringify(contents, null, 2)}\n`);
  } else {
    yield* Json.edit(path, (json) => (isObject(json) ? { ...json, ...settings } : json));
  }
  return path;
});
