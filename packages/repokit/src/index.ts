/**
 * repokit's CLI, `rk`, which manages a Repo: its packages, their manifests and
 * build configs, its settings in `.rk/settings.json`, the examples in its doc
 * comments, and its AI docs.
 *
 * @since 1.0.0
 */
import { Command } from "effect/cli";
import { aiDoc } from "./internal/commands/ai-doc.ts";
import { config } from "./internal/commands/config.ts";
import { dep } from "./internal/commands/dep.ts";
import { doctor } from "./internal/commands/doctor.ts";
import { init } from "./internal/commands/init.ts";
import { jsdoc } from "./internal/commands/jsdoc.ts";
import { pkg } from "./internal/commands/pkg.ts";
import * as Settings from "./internal/commands/settings.ts";

/**
 * repokit's root command, `rk`, with its commands noun before verb (`rk pkg add`,
 * `rk dep add`, `rk jsdoc check` and their siblings). `rk init` sets a Repo
 * up, `rk config` changes its settings, `rk doctor` runs every check, and every command but `rk init` fails
 * until it is set up.
 *
 * **When to use**
 *
 * The `rk` executable runs it with CliKit's run mode and layer, and provides
 * its `Repo` and the Draft on the disk. repokit is a CLI, so nothing outside it
 * imports this: its tests reach it as `#src/index`.
 *
 * @category commands
 * @since 1.0.0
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
