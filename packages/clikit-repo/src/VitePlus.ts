/**
 * Vite+'s formatter.
 *
 * @since 1.0.0
 */
import { Effect, FileSystem, Path } from "effect";
import { ChildProcess } from "effect/process";
import * as Subprocess from "@camocado/clikit/Subprocess";
import type * as Formatter from "./Formatter.ts";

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
          command: ChildProcess.make("vp", ["fmt", ...files], { cwd: root }),
          label: "vp fmt",
        }),
};
