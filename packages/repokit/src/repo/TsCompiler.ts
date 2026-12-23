/**
 * The Repo's TypeScript compiler: found in the root `package.json`, run as
 * the settings say, and installed or not.
 */
import type * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import type * as Settings from "./Settings.ts";
import { fileSystemFailed } from "./internal/fileSystem.ts";

/**
 * The settings about the compiler.
 */
export interface CompilerSettings extends Pick<Settings.Settings, "tsCompiler" | "effectTsGo"> {}

/** The package that installs each tool's bin, which the root lists to have it. */
const PACKAGES = {
  tsc: "typescript",
  tsrs: "tsrs",
  "effect-tsgo": "@effect/tsgo",
} as const satisfies Record<Settings.TsCompiler | "effect-tsgo", string>;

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
    // tsrs first: a TypeScript 7 Repo can list typescript for its types alone.
    tsCompiler: Option.fromUndefinedOr(
      (["tsrs", "tsc"] as const).find((compiler) => names.has(PACKAGES[compiler])),
    ),
    effectTsGo: names.has(PACKAGES["effect-tsgo"]),
  };
};

/**
 * A tsc-compatible compiler as a command, the program then its arguments, such
 * as `["effect-tsgo", "tsrs"]`: it takes `-p <tsconfig>` and `--pretty false`,
 * and prints `file(line,col): error TS…: message`.
 */
export type CompilerCommand = Array.NonEmptyReadonlyArray<string>;

/**
 * The command `jsdoc check` runs the compiler with, such as `effect-tsgo tsrs`:
 * effect-tsgo wraps either compiler.
 */
export const command = (settings: CompilerSettings): CompilerCommand =>
  settings.effectTsGo ? ["effect-tsgo", settings.tsCompiler] : [settings.tsCompiler];

/**
 * A tool the compiler settings make a check run: its bin in the root's
 * `node_modules/.bin`, the setting that asks for it, the package that
 * installs it, and the `config` flags that stop it being needed.
 */
export interface Tool {
  /** Its bin's name in `node_modules/.bin`. */
  readonly bin: string;
  /** The setting that asks for it. */
  readonly setting: keyof CompilerSettings;
  /** The npm package that installs it. */
  readonly installedBy: string;
  /** The `rk config` flags that stop it being needed. */
  readonly instead: string;
}

/**
 * The compiler `tsCompiler` names, as a tool: what a public package's
 * `build` script runs.
 */
export const compiler = (tsCompiler: Settings.TsCompiler): Tool => ({
  bin: tsCompiler,
  setting: "tsCompiler",
  installedBy: PACKAGES[tsCompiler],
  instead: "--ts-compiler <tsc|tsrs>",
});

/**
 * Every tool `jsdoc check` runs under `settings`: the compiler, and effect-tsgo
 * when it is on.
 */
export const tools = (settings: CompilerSettings): Array.NonEmptyReadonlyArray<Tool> => [
  compiler(settings.tsCompiler),
  ...(settings.effectTsGo
    ? [
        {
          bin: "effect-tsgo",
          setting: "effectTsGo",
          installedBy: PACKAGES["effect-tsgo"],
          instead: "--no-effect-tsgo",
        } satisfies Tool,
      ]
    : []),
];

/**
 * How a person fixes `tool` missing: install it, or change its setting with
 * `cli`'s `config`, such as `rk`.
 */
export const fix = (options: { readonly cli: string; readonly tool: Tool }) =>
  `add ${options.tool.installedBy} to the root's devDependencies and run vp install, or change ${options.tool.setting} with ${options.cli} config ${options.tool.instead}`;

/**
 * Those of `tools` the Repo at `root` hasn't installed at its root.
 */
export const missing = Effect.fn("TsCompiler.missing")(function* (options: {
  readonly root: string;
  readonly tools: ReadonlyArray<Tool>;
}) {
  const { root, tools } = options;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* Effect.filter(tools, (tool) => {
    const bin = path.join(root, "node_modules", ".bin", tool.bin);
    return Effect.map(
      fs.exists(bin).pipe(fileSystemFailed({ operation: "stat", path: bin })),
      (found) => !found,
    );
  });
});
