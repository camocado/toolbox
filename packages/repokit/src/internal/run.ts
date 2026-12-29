/**
 * The CLI as the `bin` runs it: over the real toolchain and Node.
 */
import { fileURLToPath } from "node:url";
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Command from "effect/cli/Command";
import packageJson from "../../package.json" with { type: "json" };
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import * as Rk from "../commands/Rk.ts";
import * as RepoError from "../repo/RepoError.ts";
import * as Services from "../repo/Services.ts";
import * as Settings from "../repo/Settings.ts";

/**
 * The Repo, with the files this package ships for commands to copy. They are found through the
 * package's own manifest, by its name, so from `src/` or a bundle alike.
 */
const RepoLive = Effect.gen(function* () {
  const path = yield* Path.Path;
  const manifest = yield* Effect.try({
    try: () => import.meta.resolve("@camocado/repokit/package.json"),
    catch: (cause) => RepoError.ShippedFilesNotFound.make({ cause }),
  });
  return Services.layer({
    templatesDir: path.join(path.dirname(fileURLToPath(manifest)), "templates"),
  });
}).pipe(Layer.unwrap);

Command.run(Rk.make(RepoLive).pipe(Command.provide(Draft.layerFileSystem), CliKit.withRunMode), {
  version: packageJson.version,
}).pipe(
  Effect.provide(
    CliKit.layer({
      rootMarker: Settings.FILE,
    }).pipe(Layer.provideMerge(NodeServices.layer)),
  ),
  NodeRuntime.runMain(CliKit.runMainOptions),
);
