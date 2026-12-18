/**
 * The files a public CLI builds with Vite+ Pack from: `rk.pack.ts`, the Pack
 * options rk writes and keeps, and the package's own Vite config, which rk
 * writes once, importing them, and leaves to the package after that.
 */
import { Effect, Path } from "effect";
import * as Draft from "@camocado/clikit/Draft";

/**
 * The Vite config rk writes for a public CLI that has none, and its build template.
 *
 * @internal
 */
export const FILE = "vite.config.ts";

/**
 * The Pack options rk writes and keeps in every public CLI, and their build template.
 *
 * @internal
 */
export const PACK = "rk.pack.ts";

/** The names Vite looks for a config under, any one of which is the package's own. */
const CONFIGS = [
  "vite.config.js",
  "vite.config.mjs",
  "vite.config.ts",
  "vite.config.cjs",
  "vite.config.mts",
  "vite.config.cts",
];

/**
 * Whether the package in `dir` has a Vite config of its own, under any name Vite reads.
 *
 * @internal
 */
export const hasConfig = Effect.fnUntraced(function* (dir: string) {
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  for (const name of CONFIGS) {
    if (yield* draft.exists(path.join(dir, name))) return true;
  }
  return false;
});
