/**
 * The Repo's TypeScript compiler: found in the root `package.json`, run as
 * the settings say, and installed or not.
 */
import { Array, Effect, FileSystem, Option, Path, Schema } from "effect";
import type * as Settings from "./settings.ts";
import { fileSystemFailed } from "./file-system.ts";

/**
 * The settings about the compiler.
 *
 * @internal
 */
export interface CompilerSettings extends Pick<Settings.Settings, "tsCompiler" | "effectTsGo"> {}

/** What a root lists its tools in: any field, so one malformed elsewhere doesn't matter here. */
const Lists = Schema.Struct({
  dependencies: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
  devDependencies: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)),
});

/**
 * The compiler settings the root's `manifest` implies: `tsrs` when it lists
 * it, even beside `typescript`, which a TypeScript 7 Repo can list for its
 * types alone; `tsc` when it lists only `typescript`; none when it lists
 * neither. effect-tsgo when it lists `@effect/tsgo`.
 *
 * @internal
 */
export const listed = (manifest: unknown) => {
  const lists = Option.getOrElse(
    Schema.decodeUnknownOption(Lists)(manifest),
    (): typeof Lists.Type => ({}),
  );
  const names = new Set(
    [lists.dependencies, lists.devDependencies].flatMap((list) => Object.keys(list ?? {})),
  );
  return {
    tsCompiler: names.has("tsrs")
      ? Option.some<Settings.TsCompiler>("tsrs")
      : names.has("typescript")
        ? Option.some<Settings.TsCompiler>("tsc")
        : Option.none<Settings.TsCompiler>(),
    effectTsGo: names.has("@effect/tsgo"),
  };
};

/**
 * A tsc-compatible compiler as a command, the program then its arguments, such
 * as `["effect-tsgo", "tsrs"]`: it takes `-p <tsconfig>` and `--pretty false`,
 * and prints `file(line,col): error TS…: message`.
 *
 * @internal
 */
export type CompilerCommand = Array.NonEmptyReadonlyArray<string>;

/**
 * The command a check runs the compiler with, such as `effect-tsgo tsrs`:
 * effect-tsgo wraps either compiler.
 *
 * @internal
 */
export const command = (settings: CompilerSettings): CompilerCommand =>
  settings.effectTsGo ? ["effect-tsgo", settings.tsCompiler] : [settings.tsCompiler];

/**
 * A tool the compiler settings make a check run: its bin in the root's
 * `node_modules/.bin`, the setting that asks for it, and the package that
 * installs it.
 *
 * @internal
 */
export interface Tool {
  readonly bin: string;
  readonly setting: keyof CompilerSettings;
  readonly installedBy: string;
}

/**
 * Every tool a check runs under `settings`: the compiler, and effect-tsgo
 * when it is on.
 *
 * @internal
 */
export const tools = (settings: CompilerSettings): Array.NonEmptyReadonlyArray<Tool> => [
  {
    bin: settings.tsCompiler,
    setting: "tsCompiler",
    installedBy: settings.tsCompiler === "tsc" ? "typescript" : "tsrs",
  },
  ...(settings.effectTsGo
    ? [{ bin: "effect-tsgo", setting: "effectTsGo", installedBy: "@effect/tsgo" } as const]
    : []),
];

/**
 * The tools `settings` make a check run that the Repo at `root` hasn't
 * installed at its root.
 *
 * @internal
 */
export const missing = Effect.fnUntraced(function* (root: string, settings: CompilerSettings) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* Effect.filter(tools(settings), (tool) => {
    const bin = path.join(root, "node_modules", ".bin", tool.bin);
    return Effect.map(fs.exists(bin).pipe(fileSystemFailed("stat", bin)), (found) => !found);
  });
});
