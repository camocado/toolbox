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
import type * as Stdio from "effect/Stdio";
import * as ChildProcess from "effect/process/ChildProcess";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import * as CliKit from "../CliKit.ts";
import { listedPackages } from "./internal/pnpmPackages.ts";
import * as Subprocess from "../Subprocess.ts";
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
      const root = yield* CliKit.Root;
      const processes = yield* Effect.context<
        ChildProcessSpawner.ChildProcessSpawner | Stdio.Stdio
      >();
      return PackageManager.PackageManager.of({
        ...(yield* PackageManager.PackageManager),
        // `vp ls` in full: a Repo's own `vp`, first on the path under `vpr`, has no short form.
        packages: listedPackages(root, ["vp", "pm", "ls", "-r", "--only-projects", "--json"]).pipe(
          Effect.provideContext(processes),
        ),
        install: Subprocess.run({
          command: ChildProcess.make("vp", ["install"], { cwd: root }),
          label: "vp install",
        }).pipe(Effect.provideContext(processes)),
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
      const root = yield* CliKit.Root;
      const processes = yield* Effect.context<
        ChildProcessSpawner.ChildProcessSpawner | Stdio.Stdio
      >();
      return Formatter.Formatter.of({
        name: Option.some("vp fmt"),
        format: (files) =>
          files.length === 0
            ? Effect.void
            : Subprocess.run({
                // A file the Repo's config ignores, such as Markdown, is no error, even when it is every one.
                command: ChildProcess.make(
                  "vp",
                  ["fmt", "--no-error-on-unmatched-pattern", ...files],
                  { cwd: root },
                ),
                label: "vp fmt",
              }).pipe(Effect.provideContext(processes)),
      });
    }),
  ),
};
