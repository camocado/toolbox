/**
 * A Library's build config, `tsconfig.build.json`: its name, the compiler options
 * it must set, and how a path is written in a config file.
 */
import type * as Path from "effect/Path";
import type * as Schema from "effect/Schema";
import { isObject } from "./internal/json.ts";

/**
 * The file name of a package's build config.
 */
export const BUILD_CONFIG = "tsconfig.build.json";

/** Compiler options the Library build requires, including overrides of inherited options. */
export const libraryEmit = {
  noEmit: false,
  rootDir: "src",
  outDir: "dist",
  declaration: true,
  declarationMap: true,
  stripInternal: true,
  sourceMap: true,
  inlineSourceMap: false,
  emitDeclarationOnly: false,
  // The clean build removes this along with the emitted files.
  tsBuildInfoFile: "dist/tsconfig.build.tsbuildinfo",
};

/**
 * A build config that emits JavaScript and external source maps alongside
 * its declarations and their maps.
 */
export const withLibraryEmit = (json: Schema.JsonObject): Schema.JsonObject => {
  const options = json["compilerOptions"];
  return {
    ...json,
    compilerOptions: { ...(isObject(options) ? options : {}), ...libraryEmit },
  };
};

/**
 * A relative path as written into a config file: `/` between segments on every
 * platform.
 */
export const toPosix = ({
  path,
  relative,
}: {
  readonly path: Pick<Path.Path, "sep">;
  readonly relative: string;
}) => relative.split(path.sep).join("/");
