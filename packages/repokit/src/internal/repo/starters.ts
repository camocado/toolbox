/**
 * The Starters repokit ships: the starting source and tests of a new package,
 * one for each kind. The manifest and `tsconfig.json` beside each only let its
 * imports resolve where it sits, so they are never part of one.
 */
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Template from "@camocado/clikit/repo/Template";
import type * as Model from "./model.ts";

/**
 * A Starter, read and ready to copy.
 *
 * @internal
 */
export interface Starter {
  /** The placeholder its files name their package by, which the copy replaces. */
  readonly packageName: string;
  /** The placeholder its files name their command by, replaced too; none for a kind with no command. */
  readonly command: string | undefined;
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
 * The Starter for a package of `kind`, in repokit's `templatesDir`. One with no
 * manifest to name its placeholders is a defect: repokit ships it.
 *
 * @internal
 */
export const read = Effect.fn("Starters.read")(function* (options: {
  readonly templatesDir: string;
  readonly kind: Model.NewKind;
}) {
  const path = yield* Path.Path;
  const dir = path.join(options.templatesDir, "starters", options.kind);
  const files = yield* Template.read({ dir, skip: ["node_modules"] });
  const { name, bin = {} } = yield* Schema.decodeUnknownEffect(Placeholders)(
    files.get("package.json"),
  ).pipe(Effect.orDie);
  const [command] = Object.keys(bin);
  return {
    packageName: name,
    command,
    files: new Map([...files].filter(([file]) => /^(src|test)\//.test(file))),
  } satisfies Starter;
});

/**
 * A Starter's files for the package `packageName`, run as `command`, with its
 * placeholders replaced.
 *
 * @internal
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
    (starter.command === undefined ? text : text.replaceAll(starter.command, command)).replaceAll(
      starter.packageName,
      packageName,
    ),
  ]);
