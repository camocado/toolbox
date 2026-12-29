#!/usr/bin/env node
/**
 * The executable: the CLI in `Cli.ts`, run on Node, over the disk. A CLI's
 * Vite config bundles it from here.
 *
 * @since 1.0.0
 */
import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Command from "effect/cli/Command";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Draft from "@camocado/clikit/Draft";
import * as Toolchain from "@camocado/clikit/repo/Toolchain";
import * as VitePlus from "@camocado/clikit/repo/VitePlus";
import * as Cli from "./Cli.ts";

// The tools of the Repo the CLI is run in, of those it supports: here pnpm run
// through Vite+, or `Pnpm.packageManager` for pnpm on its own. A Repo on another
// fails before the command that needs them runs, naming the one it found.
const cli = Cli.make(Toolchain.layer({ packageManagers: [VitePlus.pnpm] }));

// A CLI of your own reads its version from its `package.json`, as `rk`'s Starter
// does: this example has none.
Command.run(cli, { version: "0.1.0" }).pipe(
  // Without a `rootMarker`, the Root is the folder the CLI runs in. Give one,
  // such as "pnpm-workspace.yaml", for a CLI that works on a project from
  // anywhere inside it. The Draft and the platform go here, and only here, so a
  // test gives its own: files in memory, and a terminal it scripts.
  Effect.provide(
    Layer.mergeAll(CliKit.layer(), Draft.layerFileSystem).pipe(
      Layer.provideMerge(NodeServices.layer),
    ),
  ),
  // A failure nobody named then prints its trace on stderr, and stdout holds
  // only a Result.
  NodeRuntime.runMain(CliKit.runMainOptions),
);
