/**
 * The CLI as the `bin` runs it: over the real toolchain and Node. Loaded by
 * `bin.ts` once the compile cache is on.
 */
import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Effect, Layer, Path } from "effect";
import { Command } from "effect/cli";
import packageJson from "../../package.json" with { type: "json" };
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import { rk } from "../index.ts";
import * as Toolchain from "@camocado/clikit-repo/Toolchain";
import * as Repo from "@camocado/clikit-repo/Repo";

/** The Repo, with the templates this package ships, wherever it runs from. */
const RepoLive = Layer.unwrap(
  Effect.map(Path.Path, (path) =>
    Repo.layer({ templatesDir: path.resolve(import.meta.dirname, "../../templates") }),
  ),
).pipe(Layer.provide(Toolchain.layer));

const MainLive = Layer.merge(RepoLive, Draft.layerFileSystem);

Command.run(rk.pipe(Command.provide(MainLive), CliKit.withRunMode), {
  version: packageJson.version,
}).pipe(
  Effect.provide(
    CliKit.layer({
      // How this repo starts repokit: the `rk` task, then the root command.
      // Every command repokit suggests starts with it, help examples included.
      invocation: "vpr rk",
      rootMarker: Repo.ROOT_MARKER,
    }).pipe(Layer.provideMerge(NodeServices.layer)),
  ),
  NodeRuntime.runMain,
);
