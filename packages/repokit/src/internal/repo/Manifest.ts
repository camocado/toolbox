/**
 * repokit's view of a `package.json`: the library's fields, and the Repo's
 * settings on the root's.
 */
import { Effect, Schema } from "effect";
import * as PackageJson from "@camocado/clikit-repo/PackageJson";
import * as RepoError from "./RepoError.ts";
import * as Settings from "./Settings.ts";

/** @internal */
export const Manifest = Schema.Struct({
  ...PackageJson.PackageJson.fields,
  /** The fields npm replaces when it publishes, such as `exports` mapped to `dist`. */
  publishConfig: Schema.optional(Schema.JsonObject),
  /** The Repo's settings, on the root manifest; npm and pnpm ignore them. */
  [Settings.KEY]: Schema.optional(Settings.Settings),
});
/** @internal */
export interface Manifest extends Schema.Schema.Type<typeof Manifest> {}

/**
 * The fields repokit reads from a manifest's contents, failing with
 * `RepoError.InvalidManifest`, naming `path`, when one has the wrong shape.
 *
 * @internal
 */
export const decode = (
  json: Schema.JsonObject,
  path: string,
): Effect.Effect<Manifest, RepoError.InvalidManifest> =>
  Schema.decodeEffect(Manifest)(json).pipe(
    Effect.mapError((error) => new RepoError.InvalidManifest({ path, issue: error.message })),
  );
