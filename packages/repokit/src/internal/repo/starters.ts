/**
 * The Starters repokit ships: the starting source and tests of a new package,
 * one for each kind. The manifest and `tsconfig.json` beside each only let its
 * imports resolve where it sits, so they are never part of one.
 */
import { Effect, Path, Schema } from "effect";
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
  /** Each file's text, by its path from the package's folder, with `/` between segments. */
  readonly files: ReadonlyMap<string, string>;
}

const Placeholder = Schema.fromJsonString(Schema.Struct({ name: Schema.String }));

/**
 * The Starter for a package of `kind`, in repokit's `templatesDir`. One with no
 * manifest to name its placeholder is a defect: repokit ships it.
 *
 * @internal
 */
export const read = Effect.fn("Starters.read")(function* (options: {
  readonly templatesDir: string;
  readonly kind: Model.NewKind;
}) {
  const path = yield* Path.Path;
  const dir = path.join(options.templatesDir, "starters", options.kind);
  const { files } = yield* Template.read({ dir, skip: ["node_modules"] });
  const { name } = yield* Schema.decodeUnknownEffect(Placeholder)(files.get("package.json")).pipe(
    Effect.orDie,
  );
  return {
    packageName: name,
    files: new Map([...files].filter(([file]) => /^(src|test)\//.test(file))),
  } satisfies Starter;
});
