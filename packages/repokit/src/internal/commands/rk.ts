/**
 * repokit's CLI, `rk`, which manages a Repo: its packages, their manifests and
 * build configs, its settings in `.rk/settings.json`, the examples in its doc
 * comments, and its AI docs.
 */
import type * as Layer from "effect/Layer";
import * as Command from "effect/cli/Command";
import type * as Repo from "../../repo/Repo.ts";
import { aiDoc } from "./aiDoc.ts";
import { config } from "./config.ts";
import { dep } from "./dep.ts";
import { doctor } from "./doctor.ts";
import * as Init from "./init.ts";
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
 * the Draft on the disk. Each command is given `repo` itself, not the root
 * command, so that its own check comes before the Repo loads: for the settings
 * file, or for `init`, that it isn't inside another Repo. Loading first would
 * fail on the Repo's tools instead, which isn't what is wrong.
 *
 * @internal
 */
export const make = <E, R>(repo: Layer.Layer<Repo.Repo, E, R>) =>
  Command.make("rk").pipe(
    // Before its commands are added, so it holds only for `rk` with none given.
    Settings.required,
    Command.withDescription("Manage this repo"),
    Command.withSubcommands([
      Init.init.pipe(Command.provide(repo), Init.refuseInsideRepo),
      config.pipe(Command.provide(repo), Settings.required),
      doctor.pipe(Command.provide(repo), Settings.provide),
      pkg.pipe(Command.provide(repo), Settings.provide),
      dep.pipe(Command.provide(repo), Settings.provide),
      jsdoc.pipe(Command.provide(repo), Settings.provide),
      aiDoc.pipe(Command.provide(repo), Settings.provide),
    ]),
  );
