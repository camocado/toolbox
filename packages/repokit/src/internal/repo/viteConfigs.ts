/**
 * A public CLI's Vite config, which builds it with Vite+ Pack from the options
 * in `@camocado/clikit/pack`: rk writes it once, when the CLI has none, and
 * leaves it to the package after that.
 */
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Draft from "@camocado/clikit/Draft";

/**
 * The Vite config rk writes for a public CLI that has none, and its build template.
 *
 * @internal
 */
export const FILE = "vite.config.ts";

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
