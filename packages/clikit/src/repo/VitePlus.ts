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
import { commandsAtRoot } from "./internal/commandsAtRoot.ts";
import { listedPackages } from "./internal/pnpmPackages.ts";
import * as Formatter from "./Formatter.ts";
import type * as PackageJson from "./PackageJson.ts";
import * as PackageManager from "./PackageManager.ts";
import * as Pnpm from "./Pnpm.ts";

/**
 * pnpm run through Vite+, so an install, and the list of packages, use the pnpm
 * Vite+ manages. `exec` runs the `pnpm` on the path, which `vp exec` and `vpr`
 * put there.
 *
 * @category models
 * @since 1.0.0
 */
export const pnpm: PackageManager.Definition = {
  ...Pnpm.packageManager,
  layer: Layer.effect(
    PackageManager.PackageManager,
    Effect.gen(function* () {
      const commands = yield* commandsAtRoot;
      return PackageManager.PackageManager.of({
        ...(yield* PackageManager.PackageManager),
        // `vp ls` in full: a Repo's own `vp`, first on the path under `vpr`, has no short form.
        packages: listedPackages(commands, [
          "vp",
          "pm",
          "ls",
          "-r",
          "--only-projects",
          "--json",
        ]).pipe(Effect.withSpan("VitePlus.packages")),
        install: commands.run(["vp", "install"]).pipe(Effect.withSpan("VitePlus.install")),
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
  detect: Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* CliKit.Root;
    return yield* fs.exists(path.join(root, "node_modules", "vite-plus"));
  }).pipe(Effect.withSpan("VitePlus.detect")),
  layer: Layer.effect(
    Formatter.Formatter,
    Effect.gen(function* () {
      const commands = yield* commandsAtRoot;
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
