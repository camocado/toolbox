/**
 * repokit's view of a `package.json`: the library's fields, and those npm
 * replaces when it publishes.
 */
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import * as PackageJson from "@camocado/clikit/repo/PackageJson";
import * as RepoError from "./RepoError.ts";

/** The fields of a `package.json` repokit reads. */
export const Manifest = Schema.Struct({
  ...PackageJson.PackageJson.fields,
  /** The fields npm replaces when it publishes, such as `exports` mapped to `dist`. */
  publishConfig: Schema.optional(Schema.JsonObject),
});
/** The fields of a `package.json` repokit reads. */
export interface Manifest extends Schema.Schema.Type<typeof Manifest> {}

/**
 * The fields repokit reads from a manifest's contents, failing with
 * `RepoError.InvalidManifest`, naming `path`, when one has the wrong shape.
 */
export const decode = ({
  json,
  path,
}: {
  readonly json: Schema.JsonObject;
  readonly path: string;
}): Effect.Effect<Manifest, RepoError.InvalidManifest> =>
  Schema.decodeEffect(Manifest)(json).pipe(
    Effect.mapError((error) => RepoError.InvalidManifest.make({ path, issue: error.message })),
  );
