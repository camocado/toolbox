/**
 * What a package manager is to a Repo CLI: one shape for each, and finding
 * which one a Repo uses.
 *
 * Supporting another is a module that exports one `PackageManager`, as `Pnpm`
 * does, which a CLI lists in `Toolchain.layer`.
 *
 * @since 1.0.0
 */
import { Effect, FileSystem, Path, type PlatformError, Schema, type Stdio } from "effect";
import { CliError } from "effect/cli";
import type { ChildProcess, ChildProcessSpawner } from "effect/process";
import type * as CliKitError from "@camocado/clikit/CliKitError";
import type * as Draft from "@camocado/clikit/Draft";

/**
 * A package manager that can be found in a Repo, supported or not.
 *
 * @category schemas
 * @since 1.0.0
 */
export const Name = Schema.Literals(["pnpm", "npm", "yarn", "bun"]);
/**
 * A package manager that can be found in a Repo, supported or not.
 *
 * @category models
 * @since 1.0.0
 */
export type Name = typeof Name.Type;

/**
 * A package manager a CLI supports. `root` is the Repo's root, absolute.
 *
 * @category models
 * @since 1.0.0
 */
export interface PackageManager {
  /** The one it is. */
  readonly name: Name;
  /** The Workspace patterns the Repo lists its packages with, in order. */
  readonly patterns: (
    root: string,
  ) => Effect.Effect<
    ReadonlyArray<string>,
    InvalidWorkspace | PlatformError.PlatformError,
    Draft.Draft | Path.Path
  >;
  /** The folder of every package in the Repo, absolute, the root's included. */
  readonly packages: (
    root: string,
  ) => Effect.Effect<
    ReadonlyArray<string>,
    CliKitError.ProcessFailed | UnexpectedOutput,
    ChildProcessSpawner.ChildProcessSpawner | Stdio.Stdio
  >;
  /** Installs the Repo, showing its output on stderr as it runs. */
  readonly install: (
    root: string,
  ) => Effect.Effect<
    void,
    CliKitError.ProcessFailed,
    ChildProcessSpawner.ChildProcessSpawner | Stdio.Stdio
  >;
  /** The command that runs a tool the Repo has installed, such as `["tsc", "--noEmit"]`. */
  readonly exec: (
    root: string,
    tool: readonly [string, ...Array<string>],
  ) => ChildProcess.StandardCommand;
}

/**
 * A tool printed output that can't be read, such as something other than JSON.
 *
 * @category errors
 * @since 1.0.0
 */
export class UnexpectedOutput extends Schema.TaggedError<
  UnexpectedOutput,
  { readonly brand: unique symbol }
>()("UnexpectedOutput", {
  /** The command, such as `vp ls`. */
  command: Schema.String,
  /** What it printed. */
  output: Schema.String,
}) {
  override get message() {
    return `${this.command} printed unexpected output: ${this.output}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * The file that lists a Repo's Workspace patterns can't be read as one.
 *
 * @category errors
 * @since 1.0.0
 */
export class InvalidWorkspace extends Schema.TaggedError<
  InvalidWorkspace,
  { readonly brand: unique symbol }
>()("InvalidWorkspace", {
  /** The file, absolute. */
  path: Schema.String,
  /** What is wrong with it. */
  issue: Schema.String,
}) {
  override get message() {
    return `${this.path} doesn't list the Repo's packages: ${this.issue}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** The files each leaves in a Repo's root. */
const SIGNS: ReadonlyArray<{ readonly name: Name; readonly files: ReadonlyArray<string> }> = [
  { name: "pnpm", files: ["pnpm-workspace.yaml", "pnpm-lock.yaml"] },
  { name: "bun", files: ["bun.lock", "bun.lockb"] },
  { name: "yarn", files: ["yarn.lock"] },
  { name: "npm", files: ["package-lock.json"] },
];

/** Where a root `package.json` says which one it uses. */
const Declared = Schema.fromJsonString(
  Schema.Struct({
    packageManager: Schema.optional(Schema.String),
    devEngines: Schema.optional(
      Schema.Struct({
        packageManager: Schema.optional(Schema.Struct({ name: Schema.optional(Schema.String) })),
      }),
    ),
  }),
);

/**
 * The package manager the Repo at `root` uses, or `undefined` when nothing says.
 *
 * **Details**
 *
 * What the root `package.json` names wins, in `packageManager` or
 * `devEngines.packageManager`; otherwise the files it leaves, such as a lockfile.
 *
 * @category detecting
 * @since 1.0.0
 */
export const detect = Effect.fn("PackageManager.detect")(function* (root: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const manifest = path.join(root, "package.json");
  if (yield* fs.exists(manifest)) {
    // Only a hint: whoever reads the manifest reports what is wrong with it.
    const declared = yield* Schema.decodeEffect(Declared)(yield* fs.readFileString(manifest)).pipe(
      Effect.orElseSucceed(() => undefined),
    );
    const named =
      declared?.devEngines?.packageManager?.name ?? declared?.packageManager?.split("@")[0];
    const known = Name.literals.find((name) => name === named);
    if (known !== undefined) {
      return known;
    }
  }
  for (const { name, files } of SIGNS) {
    for (const file of files) {
      if (yield* fs.exists(path.join(root, file))) {
        return name;
      }
    }
  }
  return undefined;
});
