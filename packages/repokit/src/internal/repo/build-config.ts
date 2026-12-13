import { Effect, Path } from "effect";
import * as TsConfig from "@camocado/clikit-repo/TsConfig";

/**
 * The file name of a package's build config.
 *
 * @internal
 */
export const BUILD_CONFIG = "tsconfig.build.json";

/**
 * A relative path as written into a config file: `/` between segments on every
 * platform.
 *
 * @internal
 */
export const toPosix = (path: Pick<Path.Path, "sep">, relative: string) =>
  relative.split(path.sep).join("/");

/**
 * The `path` of each entry in a build config's `references`, or `undefined`
 * when it has none.
 *
 * @internal
 */
export const referencesIn = (file: string) =>
  Effect.map(TsConfig.read(file), ({ references }) => references?.map(({ path }) => path));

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
