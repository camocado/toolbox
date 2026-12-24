/**
 * The services `rk`'s commands take from the context for the Repo they work
 * in, and the layer that gives them.
 */
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Git from "@camocado/clikit/repo/Git";
import * as Repo from "@camocado/clikit/repo/Repo";
import * as Toolchain from "@camocado/clikit/repo/Toolchain";
import * as VitePlus from "@camocado/clikit/repo/VitePlus";
import * as Members from "./Members.ts";
import * as SourceComments from "./SourceComments.ts";
import * as Templates from "./Templates.ts";

/**
 * The tools repokit works with. Vite+ is its own choice of formatter, so it is
 * run whether or not the Repo has it installed yet.
 */
const toolchain = Toolchain.layer({
  packageManagers: [VitePlus.pnpm],
  formatters: [{ ...VitePlus.formatter, detect: () => Effect.succeed(true) }],
});

/** `Members` and `Templates` for the Repo at CliKit's `Root`, on the `Toolchain` given. */
export const layerOnToolchain = (options: Templates.Options) =>
  Layer.merge(Members.layer.pipe(Layer.provide(Repo.layer)), Templates.layer(options));

/**
 * Every service of the Repo at CliKit's `Root`.
 *
 * **Details**
 *
 * `Root` is the nearest folder holding the settings file, so a command works
 * from any folder in the Repo. Without one it is the current folder, which
 * `init` sets up; every other command checks for the file first.
 */
export const layer = (options: Templates.Options) =>
  layerOnToolchain(options).pipe(
    Layer.provideMerge(Layer.mergeAll(toolchain, Git.layer, SourceComments.layer)),
  );

/** What `layer` gives. A command that needs a service nothing gives doesn't compile. */
export type Services = Layer.Success<ReturnType<typeof layer>>;
