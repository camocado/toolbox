/**
 * The Starters repokit ships: the starting source and tests of a new package,
 * one for each kind. The manifest and `tsconfig.json` beside each only let its
 * imports resolve where it sits, so they are never part of one.
 */
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Template from "@camocado/clikit/repo/Template";

/**
 * A Starter, read and ready to copy.
 */
export interface Starter {
  /** The placeholder its files name their package by, which the copy replaces. */
  readonly packageName: string;
  /** The placeholder its files name their command by, replaced too; none for a kind with no command. */
  readonly command: Option.Option<string>;
  /** Each file's text, by its path from the package's folder, with `/` between segments. */
  readonly files: ReadonlyMap<string, string>;
}

const Placeholders = Schema.fromJsonString(
  Schema.Struct({
    name: Schema.String,
    bin: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
  }),
);

/**
 * The Starter in `dir`, absolute. One with no manifest to name its placeholders
 * is a defect: repokit ships it.
 */
export const read = Effect.fn("Starters.read")(function* (dir: string) {
  const files = yield* Template.read({ dir, skip: ["node_modules"] });
  const { name, bin = {} } = yield* Schema.decodeUnknownEffect(Placeholders)(
    files.get("package.json"),
  ).pipe(Effect.orDie);
  return {
    packageName: name,
    command: Option.fromUndefinedOr(Object.keys(bin)[0]),
    files: new Map([...files].filter(([file]) => /^(src|test)\//.test(file))),
  } satisfies Starter;
});

/**
 * A Starter's files for the package `packageName`, run as `command`, with its
 * placeholders replaced.
 */
export const filesFor = ({
  starter,
  packageName,
  command,
}: {
  readonly starter: Starter;
  readonly packageName: string;
  readonly command: string;
}): ReadonlyArray<readonly [file: string, text: string]> =>
  Array.from(starter.files, ([file, text]) => [
    file,
    // The command first: a package's name may hold its placeholder, as `mycli-tools` does.
    Option.match(starter.command, {
      onNone: () => text,
      onSome: (placeholder) => text.replaceAll(placeholder, command),
    }).replaceAll(starter.packageName, packageName),
  ]);
