/**
 * Vite+: its formatter, and pnpm run through it.
 *
 * @since 1.0.0
 */
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import { listedPackages } from "../internal/pnpmPackages.ts";
import * as Subprocess from "../Subprocess.ts";
import type * as Formatter from "./Formatter.ts";
import type * as PackageManager from "./PackageManager.ts";
import * as Pnpm from "./Pnpm.ts";

/**
 * pnpm run through Vite+, so a Repo needs only `vp` on the path, and uses the
 * pnpm Vite+ manages.
 *
 * @category models
 * @since 1.0.0
 */
export const pnpm: PackageManager.PackageManager = {
  ...Pnpm.packageManager,
  // `vp ls` in full: a Repo's own `vp`, first on the path under `vpr`, has no short form.
  packages: (root) => listedPackages(root, ["vp", "pm", "ls", "-r", "--only-projects", "--json"]),
  install: (root) =>
    Subprocess.run({
      command: ChildProcess.make("vp", ["install"], { cwd: root }),
      label: "vp install",
    }),
};

/**
 * `vp fmt`, used by a Repo whose root has Vite+ installed.
 *
 * @category models
 * @since 1.0.0
 */
export const formatter: Formatter.Formatter = {
  name: "vp fmt",
  detect: Effect.fn("VitePlus.detect")(function* (root) {
    const fs = yield* FileSystem.FileSystem;
    return yield* fs.exists((yield* Path.Path).join(root, "node_modules", "vite-plus"));
  }),
  format: (root, files) =>
    files.length === 0
      ? Effect.void
      : Subprocess.run({
          // A file the Repo's config ignores, such as Markdown, is no error, even when it is every one.
          command: ChildProcess.make("vp", ["fmt", "--no-error-on-unmatched-pattern", ...files], {
            cwd: root,
          }),
          label: "vp fmt",
        }),
};
