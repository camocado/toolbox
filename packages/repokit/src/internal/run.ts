/**
 * The CLI as the `bin` runs it: over the real toolchain and Node. Loaded by
 * `bin.ts` once the compile cache is on.
 */
import { fileURLToPath } from "node:url";
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Effect, Layer, Path } from "effect";
import { Command } from "effect/cli";
import packageJson from "../../package.json" with { type: "json" };
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import { rk } from "./commands/rk.ts";
import * as Repo from "./repo/repo.ts";

/**
 * The Repo, with the templates this package ships. They are found through the
 * package's own manifest, by its name, so from `src/` or a bundle alike.
 */
const RepoLive = Layer.unwrap(
  Effect.map(Path.Path, (path) =>
    Repo.layer({
      templatesDir: path.join(
        path.dirname(fileURLToPath(import.meta.resolve("@camocado/repokit/package.json"))),
        "templates",
      ),
    }),
  ),
);

const MainLive = Layer.merge(RepoLive, Draft.layerFileSystem);

Command.run(rk.pipe(Command.provide(MainLive), CliKit.withRunMode), {
  version: packageJson.version,
}).pipe(
  Effect.provide(
    CliKit.layer({
      rootMarker: Repo.ROOT_MARKER,
    }).pipe(Layer.provideMerge(NodeServices.layer)),
  ),
  NodeRuntime.runMain,
);
