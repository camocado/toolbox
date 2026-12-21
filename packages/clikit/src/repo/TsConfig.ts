/**
 * Reading and editing a `tsconfig.json` through the Draft, comments kept.
 *
 * @since 1.0.0
 */
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as CliError from "effect/cli/CliError";
import * as Json from "../Json.ts";
import { isObject } from "../internal/jsonText.ts";

const TypeId = "~@camocado/clikit/repo/TsConfig";

/**
 * The parts of a tsconfig a Repo CLI most often reads. Compiler options stay as
 * written: which exist is the compiler's to say.
 *
 * @category schemas
 * @since 1.0.0
 */
export const TsConfig = Schema.Struct({
  /** The config, or configs, this one starts from, as written. */
  extends: Schema.optionalKey(Schema.Union([Schema.String, Schema.Array(Schema.String)])),
  /** Which files it covers. */
  include: Schema.String.pipe(Schema.Array, Schema.optionalKey),
  /** The compiler's options. */
  compilerOptions: Schema.optionalKey(Schema.JsonObject),
  /** The projects built before this one. */
  references: Schema.Struct({ path: Schema.String }).pipe(Schema.Array, Schema.optionalKey),
});
/**
 * The parts of a tsconfig a Repo CLI most often reads.
 *
 * @category models
 * @since 1.0.0
 */
export interface TsConfig extends Schema.Schema.Type<typeof TsConfig> {}

/**
 * A tsconfig that isn't an object, or whose known fields have the wrong shape.
 *
 * @category errors
 * @since 1.0.0
 */
export class InvalidTsConfig extends Schema.TaggedError<InvalidTsConfig>(
  `${TypeId}/InvalidTsConfig`,
)("InvalidTsConfig", {
  /** The file, absolute. */
  path: Schema.String,
  /** What is wrong with it, as the decoder reported it. */
  issue: Schema.String,
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.path} is not a valid tsconfig: ${this.issue}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

const decodeAs = <A>(file: string, schema: Schema.Decoder<A>, json: unknown) =>
  Schema.decodeUnknownEffect(schema)(json).pipe(
    Effect.mapError((error) => InvalidTsConfig.make({ path: file, issue: error.message })),
  );

/**
 * Reads the tsconfig at `file`, as the run has left it. What it `extends` isn't
 * followed.
 *
 * @category decoding
 * @since 1.0.0
 */
export const read = Effect.fn("TsConfig.read")(function* (file: string) {
  const json = yield* Json.read(file);
  return yield* decodeAs(file, TsConfig, json);
});

/**
 * Edits the tsconfig at `file`: `f` gets everything in it and returns what it
 * should hold.
 *
 * **Example** (Checking only the source)
 *
 * ```ts
 * import * as TsConfig from "@camocado/clikit/repo/TsConfig"
 *
 * const edit = TsConfig.edit("/repo/tsconfig.json", (json) => ({ ...json, include: ["src"] }))
 * ```
 *
 * @category transforming
 * @since 1.0.0
 */
export const edit = Effect.fn("TsConfig.edit")(function* (
  file: string,
  f: (json: Schema.JsonObject) => Schema.JsonObject,
) {
  const json = yield* Json.read(file);
  const config = yield* decodeAs(file, Schema.JsonObject, json);
  const next = f(config);
  yield* Json.edit(file, () => next);
});

/**
 * Sets the projects built before this one, each a path relative to the file's
 * folder, with `/` between its segments. One already there keeps what else it says.
 *
 * @category transforming
 * @since 1.0.0
 */
export const setReferences = Effect.fn("TsConfig.setReferences")(function* (
  file: string,
  paths: ReadonlyArray<string>,
) {
  yield* edit(file, (json) => {
    const current = Array.isArray(json["references"]) ? json["references"].filter(isObject) : [];
    const references = paths.map(
      (path) => current.find((reference) => reference["path"] === path) ?? { path },
    );
    return { ...json, references };
  });
});
