/**
 * repokit's CLI, `rk`, which manages a Repo: its packages, their manifests and
 * build configs, its settings in `.rk/settings.json`, the declarations its
 * public Libraries ship, the examples in its doc comments, its AI docs, the
 * links in its Markdown, and the comments that turn its lint rules off.
 */
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Command from "effect/cli/Command";
import * as RepoError from "../repo/RepoError.ts";
import type * as Services from "../repo/Services.ts";
import { aiDoc } from "./AiDoc.ts";
import { config } from "./Config.ts";
import { dep } from "./Dep.ts";
import { doctor } from "./Doctor.ts";
import { dts } from "./Dts.ts";
import * as Init from "./Init.ts";
import { jsdoc } from "./Jsdoc.ts";
import { lint } from "./Lint.ts";
import { md } from "./Md.ts";
import { pkg } from "./Pkg.ts";
import * as Settings from "./internal/settings.ts";

/**
 * repokit's root command, `rk`, with its commands noun before verb (`rk pkg add`,
 * `rk dep add`, `rk jsdoc check` and their siblings). `rk init` sets a Repo
 * up, `rk config` changes its settings, `rk doctor` runs every check, and every command but `rk init` fails
 * until it is set up.
 *
 * **Details**
 *
 * The `rk` executable runs it with CliKit's run mode and layer, and provides
 * the Draft on the disk. Each command is given the Repo itself, not the root
 * command, so that its own check comes before the Repo loads: for the settings
 * file, or for `init`, that it isn't inside another Repo. Loading first would
 * fail on the Repo's tools instead, which isn't what is wrong.
 *
 * What the disk refuses while `services` load is named here, for all of them,
 * since they load before a handler runs, where its own pipe doesn't reach.
 */
export const make = <E, R>(services: Layer.Layer<Services.Services, E, R>) => {
  // The whole cause, which holds the trace to where it failed.
  const repo = Layer.catchCause(services, (cause) =>
    Effect.failCause(cause).pipe(RepoError.fromPlatformError, Layer.effectContext),
  );
  return Command.make("rk").pipe(
    // Before its commands are added, so it holds only for `rk` with none given.
    Settings.required,
    Command.withDescription("Manage this repo"),
    Command.withSubcommands([
      Init.init.pipe(Command.provide(repo), Init.refuseInsideRepo),
      config.pipe(Command.provide(repo), Settings.required),
      doctor.pipe(Command.provide(repo), Settings.provide),
      pkg.pipe(Command.provide(repo), Settings.provide),
      dep.pipe(Command.provide(repo), Settings.provide),
      dts.pipe(Command.provide(repo), Settings.provide),
      jsdoc.pipe(Command.provide(repo), Settings.provide),
      aiDoc.pipe(Command.provide(repo), Settings.provide),
      md.pipe(Command.provide(repo), Settings.provide),
      lint.pipe(Command.provide(repo), Settings.provide),
    ]),
  );
};
