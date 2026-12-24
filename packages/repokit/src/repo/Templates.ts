/**
 * The files repokit ships for `rk` to copy into a Repo: a Starter for each kind
 * of package, in `starters`, and what a public CLI builds with, in `build`.
 */
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import * as Draft from "@camocado/clikit/Draft";
import type * as Model from "./Model.ts";
import * as Starters from "./Starters.ts";
import { fileSystemFailed } from "./internal/fileSystem.ts";

/** The shape of the `Templates` service. */
export interface Service {
  /** The Starter for a package of `kind`. */
  readonly starter: (
    kind: Model.NewKind,
  ) => Effect.Effect<Starters.Starter, PlatformError.PlatformError>;
  /**
   * The text of the build template `file`, which rk writes as it is. Read through the Draft, as
   * a Repo that has repokit as a package holds its templates too, and a run may have changed them.
   */
  readonly build: (file: string) => Effect.Effect<string, PlatformError.PlatformError, Draft.Draft>;
}

/** Where the templates are. */
export interface Options {
  /** The folder repokit ships them in, absolute. */
  readonly templatesDir: string;
}

/**
 * The files repokit ships for `rk` to copy.
 *
 * @effect-expect-leaking Draft
 */
export class Templates extends Context.Service<Templates, Service>()(
  "@camocado/repokit/Templates",
) {}

/** Builds the `Templates` service over the folder repokit ships them in. */
export const make = Effect.fnUntraced(function* (options: Options) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const context = yield* Effect.context<FileSystem.FileSystem | Path.Path>();
  const dir = yield* fs
    .realPath(options.templatesDir)
    .pipe(fileSystemFailed({ operation: "resolve", path: options.templatesDir }));
  return Templates.of({
    starter: (kind) =>
      Starters.read(path.join(dir, "starters", kind)).pipe(Effect.provideContext(context)),
    build: Effect.fn("Templates.build")(function* (file) {
      const draft = yield* Draft.Draft;
      return yield* draft.readFileString(path.join(dir, "build", file));
    }),
  });
});

/** `Templates` over the folder repokit ships them in. */
export const layer = (options: Options) => Layer.effect(Templates, make(options));
