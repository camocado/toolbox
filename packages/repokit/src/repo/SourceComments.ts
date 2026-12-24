/**
 * The comments in a source file, as the parser in the Repo's own Vite reads
 * them: Oxc, which oxlint is built on too. Only a parser tells a comment from a
 * string, a regular expression or JSX text that looks like one.
 */
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Predicate from "effect/Predicate";
import * as Schema from "effect/Schema";
import * as CliKit from "@camocado/clikit/CliKit";

/**
 * A comment in a source file.
 */
export interface Comment {
  /** What is in it, less the marks that open and close it, trimmed. */
  readonly text: string;
  /** The line it starts on, from 1. */
  readonly line: number;
  /** The column it starts at, from 1. */
  readonly column: number;
}

/**
 * Every comment in `code`, in order; none when it doesn't parse, which lint and
 * the compiler report.
 */
export type CommentsIn = (options: {
  /** Its name, whose extension says what syntax it holds. */
  readonly file: string;
  readonly code: string;
}) => Effect.Effect<ReadonlyArray<Comment>>;

/**
 * The shape of the `SourceComments` service.
 */
export interface Service {
  /**
   * Loads the parser, which only a Repo with source files needs; none when the
   * Repo hasn't installed it, or has one too old.
   */
  readonly parser: Effect.Effect<Option.Option<CommentsIn>>;
}

/**
 * The parser that reads the comments in a Repo's source files.
 */
export class SourceComments extends Context.Service<SourceComments, Service>()(
  "@camocado/repokit/SourceComments",
) {}

/** What is read of a parsed file. */
const Parsed = Schema.Struct({
  comments: Schema.Array(Schema.Struct({ value: Schema.String, start: Schema.Int })),
});

/** The parser's options for a file: oxlint reads JSX in any JavaScript, which Vite's parser doesn't by default. */
const optionsFor = (file: string) =>
  /\.m?js$/.test(file)
    ? { lang: "jsx" }
    : file.endsWith(".cjs")
      ? { lang: "jsx", sourceType: "commonjs" }
      : {};

/**
 * Loads `CommentsIn` from the Vite that the `vite-plus` installed at `root`,
 * absolute, runs on. It is a native module, so rk's bundle can't hold it.
 */
const load = Effect.fn("SourceComments.load")(function* (root: string) {
  const path = yield* Path.Path;
  const vite = yield* Effect.tryPromise({
    try: (): Promise<unknown> => {
      const vitePlus = createRequire(path.join(root, "package.json")).resolve(
        "vite-plus/package.json",
      );
      return import(pathToFileURL(createRequire(vitePlus).resolve("vite")).href);
    },
    // Why it didn't load changes nothing: the fix is to install it.
    catch: () => "NotLoaded" as const,
  }).pipe(Effect.option);
  return Option.flatMap(vite, (module): Option.Option<CommentsIn> => {
    if (!Predicate.hasProperty(module, "parseSync") || !Predicate.isFunction(module.parseSync)) {
      return Option.none();
    }
    const { parseSync } = module;
    return Option.some(
      Effect.fnUntraced(function* ({ file, code }) {
        const { comments } = yield* Schema.decodeUnknownEffect(Parsed)(
          parseSync(file, code, optionsFor(file)),
        ).pipe(Effect.orDie);
        return comments.map(({ value, start }) => {
          const before = code.slice(0, start).split(/\r\n|[\n\r\u2028\u2029]/);
          return {
            text: value.trim(),
            line: before.length,
            column: (before.at(-1) ?? "").length + 1,
          };
        });
      }),
    );
  });
});

const make = Effect.gen(function* () {
  const root = yield* CliKit.Root;
  const path = yield* Path.Path;
  return SourceComments.of({
    parser: Effect.provideService(load(root), Path.Path, path),
  });
});

/**
 * The parser in the Vite that the Repo at CliKit's `Root` has installed.
 */
export const layer = Layer.effect(SourceComments, make);
