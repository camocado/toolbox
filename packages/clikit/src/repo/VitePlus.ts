/**
 * Vite+: its formatter, pnpm run through it, and what it orders a build by.
 *
 * @since 1.0.0
 */
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as CliKit from "../CliKit.ts";
import { pnpmExec } from "./internal/pnpmExec.ts";
import { listedPackages } from "./internal/pnpmPackages.ts";
import { vpCommands } from "./internal/vpCommands.ts";
import * as Formatter from "./Formatter.ts";
import type * as PackageJson from "./PackageJson.ts";
import * as PackageManager from "./PackageManager.ts";
import * as Pnpm from "./Pnpm.ts";

/** Whether the Repo at `root` has Vite+ installed. */
const hasVitePlus = Effect.fnUntraced(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* fs.exists(path.join(root, "node_modules", "vite-plus"));
});

/**
 * pnpm run through Vite+, so an install, and the list of packages, use the pnpm
 * Vite+ manages, and nothing needs more than `vp` on the `PATH`.
 *
 * @category models
 * @since 1.0.0
 */
export const pnpm: PackageManager.Definition = {
  ...Pnpm.packageManager,
  layer: Layer.effect(
    PackageManager.PackageManager,
    Effect.gen(function* () {
      const root = yield* CliKit.Root;
      const context = yield* Effect.context<FileSystem.FileSystem | Path.Path>();
      const commands = yield* vpCommands;
      const pnpm = yield* PackageManager.PackageManager;
      return PackageManager.PackageManager.of({
        ...pnpm,
        // `vp ls` in full: a Repo's own `vp`, first on the path under `vpr`, has no short form.
        packages: listedPackages(commands, [
          "vp",
          "pm",
          "ls",
          "-r",
          "--only-projects",
          "--json",
        ]).pipe(Effect.withSpan("VitePlus.packages")),
        install: commands
          .run(["vp", "install", "--no-frozen-lockfile"], { label: "vp install" })
          .pipe(Effect.withSpan("VitePlus.install")),
        exec: Effect.fn("VitePlus.exec")(function* (tool) {
          const onVitePlus = yield* hasVitePlus(root).pipe(
            Effect.provideContext(context),
            // When there is no telling, what runs a tool without Vite+ runs one with it too.
            Effect.orElseSucceed(() => false),
          );
          if (onVitePlus) {
            return yield* commands.outputAndExitCode(["vp", "exec", ...tool]);
          }
          // Without Vite+, the global `vp` warns on `exec`. Only it has `env`: where a package's own
          // `vp` comes first on the path, as under `vpr`, so does a pnpm.
          return yield* pnpm
            .exec(tool)
            .pipe(
              Effect.catchTag("ProcessNotStarted", (error) =>
                error.notOnPath === undefined
                  ? Effect.fail(error)
                  : commands.outputAndExitCode(["vp", "env", "exec", ...pnpmExec(tool)]),
              ),
            );
        }),
      });
    }),
  ).pipe(Layer.provide(Pnpm.packageManager.layer)),
};

/**
 * `vp fmt`, used by a Repo whose root has Vite+ installed.
 *
 * @category models
 * @since 1.0.0
 */
export const formatter: Formatter.Definition = {
  detect: Effect.flatMap(CliKit.Root, hasVitePlus).pipe(Effect.withSpan("VitePlus.detect")),
  layer: Layer.effect(
    Formatter.Formatter,
    Effect.gen(function* () {
      const commands = yield* vpCommands;
      return Formatter.Formatter.of({
        name: Option.some("vp fmt"),
        format: Effect.fn("VitePlus.format")(function* (files) {
          if (files.length === 0) return;
          // A file the Repo's config ignores, such as Markdown, is no error, even when it is every one.
          const command = ["vp", "fmt", "--no-error-on-unmatched-pattern", ...files] as const;
          yield* commands.run(command, { label: "vp fmt" });
        }),
      });
    }),
  ),
};

/**
 * The fields `vp run -r` orders packages by, such as for a build. It follows
 * the Repo dependencies in them alone, and doesn't follow `optionalDependencies`.
 *
 * **Details**
 *
 * It refuses to run a script when these lead round in a cycle through a package
 * that has the script. A package that lists itself is no cycle to it.
 *
 * **Example** (The cycles that stop a build)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as DependencyGraph from "@camocado/clikit/repo/DependencyGraph"
 * import * as PackageJson from "@camocado/clikit/repo/PackageJson"
 * import * as Repo from "@camocado/clikit/repo/Repo"
 * import * as VitePlus from "@camocado/clikit/repo/VitePlus"
 *
 * const cycles = Effect.gen(function* () {
 *   const packages = yield* (yield* Repo.Repo).packages
 *   const buildOrder = DependencyGraph.make(packages, {
 *     where: (dependency) =>
 *       VitePlus.buildOrderFields.includes(dependency.field) &&
 *       PackageJson.isRepoDependency(dependency)
 *   })
 *   return DependencyGraph.shortestCycles(buildOrder)
 * })
 * ```
 *
 * @category constants
 * @since 1.0.0
 */
export const buildOrderFields: ReadonlyArray<PackageJson.DependencyField> = [
  "dependencies",
  "peerDependencies",
  "devDependencies",
];
