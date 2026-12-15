/**
 * repokit's CLI, `rk`, which manages a Repo: its packages, their manifests and
 * build configs, its settings in `.rk/settings.json`, the examples in its doc
 * comments, and its AI docs.
 */
import { Command } from "effect/cli";
import { aiDoc } from "./ai-doc.ts";
import { config } from "./config.ts";
import { dep } from "./dep.ts";
import { doctor } from "./doctor.ts";
import { init } from "./init.ts";
import { jsdoc } from "./jsdoc.ts";
import { pkg } from "./pkg.ts";
import * as Settings from "./settings.ts";

/**
 * repokit's root command, `rk`, with its commands noun before verb (`rk pkg add`,
 * `rk dep add`, `rk jsdoc check` and their siblings). `rk init` sets a Repo
 * up, `rk config` changes its settings, `rk doctor` runs every check, and every command but `rk init` fails
 * until it is set up.
 *
 * **Details**
 *
 * The `rk` executable runs it with CliKit's run mode and layer, and provides
 * its `Repo` and the Draft on the disk.
 *
 * @internal
 */
export const rk = Command.make("rk").pipe(
  Command.withDescription("Manage this repo"),
  Command.withSubcommands([
    init,
    config,
    Settings.provide(doctor),
    Settings.provide(pkg),
    Settings.provide(dep),
    Settings.provide(jsdoc),
    Settings.provide(aiDoc),
  ]),
);
