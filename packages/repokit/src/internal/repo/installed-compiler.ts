import { Effect, FileSystem, Option, Path } from "effect";
import type * as Settings from "./Settings.ts";
import { fileSystemFailed } from "./file-system.ts";

/**
 * The compilers looked for, by the executables each needs, the first found
 * winning: `effect-tsgo` over the compiler it patches, since a Repo that
 * installs it means to use it. It runs a `tsc` of its own when none is installed.
 */
const COMPILERS: ReadonlyArray<{
  readonly needs: ReadonlyArray<string>;
  readonly command: Settings.CompilerCommand;
}> = [
  { needs: ["effect-tsgo", "tsrs"], command: ["effect-tsgo", "tsrs"] },
  { needs: ["effect-tsgo"], command: ["effect-tsgo", "tsc"] },
  { needs: ["tsrs"], command: ["tsrs"] },
  { needs: ["tsgo"], command: ["tsgo"] },
  { needs: ["tsc"], command: ["tsc"] },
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
  const found = yield* Effect.findFirst(COMPILERS, ({ needs }) =>
    Effect.map(Effect.forEach(needs, isInstalled), (installed) => installed.every(Boolean)),
  );
  return Option.map(found, ({ command }) => command);
});
