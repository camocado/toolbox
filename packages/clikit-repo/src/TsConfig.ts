/**
 * Reading and editing a `tsconfig.json` through the Draft, comments kept.
 *
 * @since 1.0.0
 */
import { Effect, Schema } from "effect";
import { CliError } from "effect/cli";
import * as Json from "@camocado/clikit/Json";

/**
 * The parts of a tsconfig a Repo CLI most often reads. Compiler options stay as
 * written: which exist is the compiler's to say.
 *
 * @category schemas
 * @since 1.0.0
 */
export const TsConfig = Schema.Struct({
  /** The config, or configs, this one starts from, as written. */
  extends: Schema.optional(Schema.Union([Schema.String, Schema.Array(Schema.String)])),
  /** Which files it covers. */
  include: Schema.optional(Schema.Array(Schema.String)),
  /** The compiler's options. */
  compilerOptions: Schema.optional(Schema.JsonObject),
  /** The projects built before this one. */
  references: Schema.optional(Schema.Array(Schema.Struct({ path: Schema.String }))),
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
export class InvalidTsConfig extends Schema.TaggedError<
  InvalidTsConfig,
  { readonly brand: unique symbol }
>()("InvalidTsConfig", {
  /** The file, absolute. */
  path: Schema.String,
  /** What is wrong with it, as the decoder reported it. */
  issue: Schema.String,
}) {
  override get message() {
    return `${this.path} is not a valid tsconfig: ${this.issue}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

const decodeAs = <A>(file: string, schema: Schema.Decoder<A>, json: unknown) =>
  Schema.decodeUnknownEffect(schema)(json).pipe(
    Effect.mapError((error) => new InvalidTsConfig({ path: file, issue: error.message })),
  );

/**
 * Reads the tsconfig at `file`, as the run has left it. What it `extends` isn't
 * followed.
 *
 * @category reading
 * @since 1.0.0
 */
export const read = Effect.fn("TsConfig.read")(function* (file: string) {
  return yield* decodeAs(file, TsConfig, yield* Json.read(file));
});

/**
 * Edits the tsconfig at `file`: `f` gets everything in it and returns what it
 * should hold.
 *
 * **Example** (Turning a compiler option on)
 *
 * ```ts
 * import * as TsConfig from "@camocado/clikit-repo/TsConfig"
 *
 * const strict = TsConfig.setCompilerOptions("/repo/tsconfig.json", { strict: true })
 * ```
 *
 * @category editing
 * @since 1.0.0
 */
export const edit = Effect.fn("TsConfig.edit")(function* (
  file: string,
  f: (json: Schema.JsonObject) => Schema.JsonObject,
) {
  const next = f(yield* decodeAs(file, Schema.JsonObject, yield* Json.read(file)));
  yield* Json.edit(file, () => next);
});

/**
 * Sets what the tsconfig at `file` starts from.
 *
 * @category editing
 * @since 1.0.0
 */
export const setExtends = Effect.fn("TsConfig.setExtends")(function* (
  file: string,
  from: string | ReadonlyArray<string>,
) {
  yield* edit(file, (json) => ({ ...json, extends: from }));
});

/**
 * Sets the projects built before this one, each a path relative to the file's
 * folder, with `/` between its segments.
 *
 * @category editing
 * @since 1.0.0
 */
export const setReferences = Effect.fn("TsConfig.setReferences")(function* (
  file: string,
  paths: ReadonlyArray<string>,
) {
  yield* edit(file, (json) => ({ ...json, references: paths.map((path) => ({ path })) }));
});

/**
 * Sets each of `options`, leaving the compiler's other options as they are.
 *
 * @category editing
 * @since 1.0.0
 */
export const setCompilerOptions = Effect.fn("TsConfig.setCompilerOptions")(function* (
  file: string,
  options: Schema.JsonObject,
) {
  const { compilerOptions = {} } = yield* read(file);
  yield* edit(file, (json) => ({ ...json, compilerOptions: { ...compilerOptions, ...options } }));
});
