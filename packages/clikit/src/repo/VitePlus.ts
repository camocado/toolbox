/**
 * Vite+: its formatter, and pnpm run through it.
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
import * as PackageManager from "./PackageManager.ts";
import * as Pnpm from "./Pnpm.ts";

/**
 * pnpm run through Vite+, so a Repo needs only `vp` on the path, and uses the
 * pnpm Vite+ manages.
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
