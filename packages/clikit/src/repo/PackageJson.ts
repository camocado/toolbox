/**
 * Reading and editing `package.json` through the Draft.
 *
 * Edits go through CliKit's `Json.edit`, so keys this module doesn't know, and
 * the place of every key, stay as they were.
 *
 * @since 1.0.0
 */
import * as Effect from "effect/Effect";
import * as Function from "effect/Function";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as CliError from "effect/cli/CliError";
import * as Draft from "../Draft.ts";
import * as Json from "../Json.ts";
import { isObject } from "../internal/jsonText.ts";

const TypeId = "~@camocado/clikit/repo/PackageJson";

/**
 * A field of `package.json` that lists dependencies.
 *
 * @category schemas
 * @since 1.0.0
 */
export const DependencyField = Schema.Literals([
  "dependencies",
  "peerDependencies",
  "devDependencies",
  "optionalDependencies",
]);
/**
 * A field of `package.json` that lists dependencies.
 *
 * @category models
 * @since 1.0.0
 */
export type DependencyField = typeof DependencyField.Type;

const StringRecord = Schema.optionalKey(Schema.Record(Schema.String, Schema.String));

/**
 * The fields of `package.json` a Repo CLI most often reads.
 *
 * **Details**
 *
 * A known field of the wrong shape fails the decode, and any other key is left
 * out. A CLI that keeps fields of its own there spreads `PackageJson.fields`
 * into a Struct with them.
 *
 * @category schemas
 * @since 1.0.0
 */
export const PackageJson = Schema.Struct({
  /** The package's name, scope included. */
  name: Schema.optionalKey(Schema.String),
  /** The package's version. */
  version: Schema.optionalKey(Schema.String),
  /** `true` for a package that is never published. */
  private: Schema.optionalKey(Schema.Boolean),
  /** What the package is for, in a sentence, as npm shows it. */
  description: Schema.optionalKey(Schema.String),
  /** The files npm packs, as patterns from the package's folder; every file when it has none. */
  files: Schema.String.pipe(Schema.Array, Schema.optionalKey),
  /** The module a consumer gets when nothing in `exports` says otherwise. */
  main: Schema.optionalKey(Schema.String),
  /** The command, or each command by its name, and the file it runs. */
  bin: Schema.optionalKey(
    Schema.Union([Schema.String, Schema.Record(Schema.String, Schema.String)]),
  ),
  /** Each script's command, by its name. */
  scripts: StringRecord,
  /** Dependencies the package needs at run time. */
  dependencies: StringRecord,
  /** Dependencies the package's consumer provides. */
  peerDependencies: StringRecord,
  /** Dependencies only the package's own tests and tools need. */
  devDependencies: StringRecord,
  /** Dependencies the package runs without, when they fail to install. */
  optionalDependencies: StringRecord,
});
/**
 * The fields of `package.json` a Repo CLI most often reads.
 *
 * @category models
 * @since 1.0.0
 */
export interface PackageJson extends Schema.Schema.Type<typeof PackageJson> {}

/**
 * A `package.json` that isn't a JSON object, or whose known fields have the
 * wrong shape.
 *
 * @category errors
 * @since 1.0.0
 */
export class InvalidPackageJson extends Schema.TaggedError<InvalidPackageJson>(
  `${TypeId}/InvalidPackageJson`,
)("InvalidPackageJson", {
  /** The file, absolute. */
  path: Schema.String,
  /** What is wrong with it, as the decoder reported it. */
  issue: Schema.String,
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.path} is not a valid manifest: ${this.issue}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A `package.json` as both everything in it and the fields decoded from it.
 *
 * @category models
 * @since 1.0.0
 */
export interface Decoded {
  /** Everything in the file. */
  readonly json: Schema.JsonObject;
  /** The fields decoded from `json`. */
  readonly manifest: PackageJson;
}

/**
 * Reads the `package.json` at `file`, as the run has left it.
 *
 * **Details**
 *
 * Fails with `InvalidPackageJson`, naming the file, when it isn't a JSON object
 * or a known field has the wrong shape, and with Effect's `PlatformError` when
 * it can't be read.
 *
 * @category decoding
 * @since 1.0.0
 */
export const read = Effect.fn("PackageJson.read")(function* (file: string) {
  const draft = yield* Draft.Draft;
  const text = yield* draft.readFileString(file);
  const json = yield* Schema.decodeEffect(Schema.fromJsonString(Schema.JsonObject))(text).pipe(
    Effect.mapError((error) => InvalidPackageJson.make({ path: file, issue: error.message })),
  );
  const manifest = yield* Schema.decodeEffect(PackageJson)(json).pipe(
    Effect.mapError((error) => InvalidPackageJson.make({ path: file, issue: error.message })),
  );
  return { json, manifest } satisfies Decoded;
});

/**
 * Edits the `package.json` at `file`: `f` gets everything in it and returns
 * what it should hold.
 *
 * **Example** (Making a package ES modules)
 *
 * ```ts
 * import * as PackageJson from "@camocado/clikit/repo/PackageJson"
 *
 * const edit = PackageJson.edit("/repo/package.json", (json) => ({ ...json, type: "module" }))
 * ```
 *
 * @category transforming
 * @since 1.0.0
 */
export const edit = Effect.fn("PackageJson.edit")(function* (
  file: string,
  f: (json: Schema.JsonObject) => Schema.JsonObject,
) {
  const { json } = yield* read(file);
  const next = f(json);
  yield* Json.edit(file, () => next);
});

/**
 * One dependency a package lists.
 *
 * @category models
 * @since 1.0.0
 */
export interface Dependency {
  /** The field it is listed in. */
  readonly field: DependencyField;
  /** The name of the package depended on. */
  readonly name: string;
  /** What is asked for, such as `^1.0.0` or `workspace:*`. */
  readonly specifier: string;
}

/**
 * Every dependency a package lists in `fields`, or in any field.
 *
 * @category getters
 * @since 1.0.0
 */
export const dependencies: {
  /**
   * Every dependency a package lists in `fields`, or in any field.
   *
   * @category getters
   * @since 1.0.0
   */
  (fields?: ReadonlyArray<DependencyField>): (manifest: PackageJson) => ReadonlyArray<Dependency>;
  /**
   * Every dependency a package lists in `fields`, or in any field.
   *
   * @category getters
   * @since 1.0.0
   */
  (manifest: PackageJson, fields?: ReadonlyArray<DependencyField>): ReadonlyArray<Dependency>;
} = Function.dual(
  (args) => Predicate.isObject(args[0]),
  (
    manifest: PackageJson,
    fields: ReadonlyArray<DependencyField> = DependencyField.literals,
  ): ReadonlyArray<Dependency> =>
    fields.flatMap((field) =>
      Object.entries(manifest[field] ?? {}).map(([name, specifier]) => ({
        field,
        name,
        specifier,
      })),
    ),
);

/**
 * Whether a dependency is on a package of the same Repo, asked for with pnpm's
 * `workspace:` protocol, rather than one installed from npm.
 *
 * **Details**
 *
 * It goes by the specifier alone, so it is `true` of one no package in the Repo
 * answers to, which pnpm refuses to install.
 *
 * **Example** (Telling the two apart)
 *
 * ```ts
 * import * as PackageJson from "@camocado/clikit/repo/PackageJson"
 *
 * const field = "dependencies"
 * PackageJson.isRepoDependency({ field, name: "@acme/core", specifier: "workspace:^" }) // => true
 * PackageJson.isRepoDependency({ field, name: "effect", specifier: "^4.2.1" }) // => false
 * ```
 *
 * @category guards
 * @since 1.0.0
 */
export const isRepoDependency = ({ specifier }: Dependency): boolean =>
  specifier.startsWith("workspace:");

/**
 * Every Repo dependency a package lists, in any field.
 *
 * @see {@link isRepoDependency} for what counts as one
 * @category getters
 * @since 1.0.0
 */
export const repoDependencies = (manifest: PackageJson): ReadonlyArray<Dependency> =>
  dependencies(manifest).filter(isRepoDependency);

const isDependencyField = Schema.is(DependencyField);

/** `json` without `name` in any dependency field; a field left empty goes. */
const without = (json: Schema.JsonObject, name: string): Schema.JsonObject =>
  Object.fromEntries(
    Object.entries(json).flatMap(([key, value]) => {
      if (!isDependencyField(key) || !isObject(value) || !(name in value)) {
        return [[key, value]];
      }
      const rest = Object.entries(value).filter(([listed]) => listed !== name);
      return rest.length === 0 ? [] : [[key, Object.fromEntries(rest)]];
    }),
  );

/**
 * A manifest that lists a dependency in `field` alone, taken out of any other,
 * with the field's entries sorted by name as package managers write them.
 *
 * **When to use**
 *
 * Inside an `edit` that changes more than the dependency; `setDependency`
 * edits a file for it alone.
 *
 * **Example** (Adding a devDependency)
 *
 * ```ts
 * import * as PackageJson from "@camocado/clikit/repo/PackageJson"
 *
 * const added = PackageJson.withDependency({
 *   field: "devDependencies",
 *   name: "effect",
 *   specifier: "^4.2.1"
 * })({ name: "@acme/tool" })
 * // => { name: "@acme/tool", devDependencies: { effect: "^4.2.1" } }
 * ```
 *
 * @category transforming
 * @since 1.0.0
 */
export const withDependency =
  ({ field, name, specifier }: Dependency) =>
  (json: Schema.JsonObject): Schema.JsonObject => {
    const entries = { ...(isObject(json[field]) ? json[field] : {}), [name]: specifier };
    const sorted = Object.fromEntries(
      Object.entries(entries).sort(([a], [b]) => a.localeCompare(b)),
    );
    // The field keeps its place when the dependency was its only entry.
    const others = without({ ...json, [field]: {} }, name);
    return { ...others, [field]: sorted };
  };

/**
 * Lists a dependency in `field` alone, taking it out of any other, with the
 * field's entries sorted by name as package managers write them.
 *
 * @category transforming
 * @since 1.0.0
 */
export const setDependency = Effect.fn("PackageJson.setDependency")(function* (
  file: string,
  dependency: Dependency,
) {
  yield* edit(file, withDependency(dependency));
});

/**
 * Takes a dependency out of every field that lists it. A field left empty goes
 * too, so the file reads as if it never had one.
 *
 * @category transforming
 * @since 1.0.0
 */
export const removeDependency = Effect.fn("PackageJson.removeDependency")(function* (
  file: string,
  name: string,
) {
  yield* edit(file, (json) => without(json, name));
});
