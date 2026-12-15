import { Effect, Path, type Schema } from "effect";
import * as TsConfig from "@camocado/clikit-repo/TsConfig";
import { isObject } from "./json.ts";

/**
 * The file name of a package's build config.
 *
 * @internal
 */
export const BUILD_CONFIG = "tsconfig.build.json";

/** The options that make a build config emit source maps, which tsdown writes instead. */
const NOT_EMITTED = new Set(["sourceMap", "inlineSourceMap", "inlineSources"]);

/**
 * A build config that emits only declarations and their maps: tsdown writes
 * the JavaScript, with its own source maps. Its other options stay as they are.
 *
 * @internal
 */
export const withDeclarationsOnly = (json: Schema.JsonObject): Schema.JsonObject => {
  const options = json["compilerOptions"];
  const current = isObject(options) ? options : {};
  return {
    ...json,
    compilerOptions: {
      ...Object.fromEntries(Object.entries(current).filter(([key]) => !NOT_EMITTED.has(key))),
      emitDeclarationOnly: true,
    },
  };
};

/**
 * A relative path as written into a config file: `/` between segments on every
 * platform.
 *
 * @internal
 */
export const toPosix = (path: Pick<Path.Path, "sep">, relative: string) =>
  relative.split(path.sep).join("/");

/**
 * What a tsconfig in `toDir` extends to reach the file that `from` names in
 * one in `fromDir`. A package it extends by name stays as it is.
 *
 * @internal
 */
export const retargeted = (options: {
  readonly from: string;
  readonly fromDir: string;
  readonly toDir: string;
  readonly path: Pick<Path.Path, "relative" | "resolve" | "sep">;
}): string => {
  const { from, fromDir, toDir, path } = options;
  if (!/^\.{1,2}\//.test(from)) {
    return from;
  }
  const relative = toPosix(path, path.relative(toDir, path.resolve(fromDir, from)));
  return relative.startsWith(".") ? relative : `./${relative}`;
};

/**
 * Repoints what the tsconfig at `file`, copied from `fromDir`, extends. A
 * template is a package in the Repo, so its `extends` resolves from where the
 * template sits, and its copy lands at a different depth.
 *
 * @internal
 */
export const retargetExtends = Effect.fnUntraced(function* (options: {
  readonly file: string;
  readonly fromDir: string;
}) {
  const { file, fromDir } = options;
  const path = yield* Path.Path;
  const { extends: current } = yield* TsConfig.read(file);
  if (current !== undefined) {
    const retarget = (from: string) =>
      retargeted({ from, fromDir, toDir: path.dirname(file), path });
    yield* TsConfig.setExtends(
      file,
      typeof current === "string" ? retarget(current) : current.map(retarget),
    );
  }
});
