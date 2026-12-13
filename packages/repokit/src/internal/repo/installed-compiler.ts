/**
 * Finding a TypeScript compiler the Repo has installed.
 */
import { Effect, FileSystem, Path } from "effect";
import type * as Settings from "./Settings.ts";
import { fileSystemFailed } from "./file-system.ts";

/**
 * The compilers looked for, the first found winning: one patched by Effect
 * over the same one alone, since a Repo that installs the patch means to use it.
 * Each word names an executable the compiler needs installed.
 */
const COMPILERS: ReadonlyArray<Settings.CompilerCommand> = [
  ["effect-tsgo", "tsrs"],
  ["effect-tsgo", "tsc"],
  ["tsrs"],
  ["tsgo"],
  ["tsc"],
];

/**
 * The first compiler the Repo at `root` has installed at its root, if any.
 *
 * @internal
 */
export const installedCompiler = Effect.fnUntraced(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const isInstalled = (name: string) => {
    const bin = path.join(root, "node_modules", ".bin", name);
    return fs.exists(bin).pipe(fileSystemFailed("stat", bin));
  };
  return yield* Effect.findFirst(COMPILERS, (command) =>
    Effect.map(Effect.forEach(command, isInstalled), (found) => found.every(Boolean)),
  );
});
