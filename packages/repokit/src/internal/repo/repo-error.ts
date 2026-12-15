/**
 * The errors working in a Repo raises: reading the Repo, naming its packages, planning
 * changes to it, and the filesystem and processes underneath.
 *
 * Each is a plain `Schema.TaggedError` with a plain-text `message` built from
 * its fields, which it also gives as Effect's `userMessage`, so `Command.run`
 * prints it under its `ERROR` heading. All exit 1, Effect's default.
 */
import { Effect, PlatformError, Predicate, Schema } from "effect";
import { CliError } from "effect/cli";
import * as Settings from "./settings.ts";

/**
 * How to write a valid package name, shown wherever a name is rejected:
 * at the prompt as well as after it.
 *
 * @internal
 */
export const nameHint = "use lowercase kebab-case, e.g. my-package or @repo/my-package";

/**
 * A package name that isn't lowercase kebab-case.
 *
 * **Details**
 *
 * `Model.decodePackageName` fails with it.
 *
 * @internal
 */
export class InvalidName extends Schema.TaggedError<
  InvalidName,
  { readonly brand: unique symbol }
>()("InvalidName", {
  /** The name as it was given. */
  input: Schema.String,
}) {
  override get message() {
    return `${this.input} is not a valid package name — ${nameHint}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * An npm scope that isn't a lowercase name such as `@your-org`.
 *
 * **Details**
 *
 * `Model.decodeScope` fails with it.
 *
 * @internal
 */
export class InvalidScope extends Schema.TaggedError<
  InvalidScope,
  { readonly brand: unique symbol }
>()("InvalidScope", {
  /** The scope as it was given. */
  input: Schema.String,
}) {
  override get message() {
    return `${this.input} is not a valid scope — use a lowercase name such as @your-org`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A root `package.json` that lists no TypeScript compiler `init` knows, so it
 * can't set `tsCompiler`.
 *
 * @internal
 */
export class NoCompilerListed extends Schema.TaggedError<
  NoCompilerListed,
  { readonly brand: unique symbol }
>()("NoCompilerListed", {}) {
  override get message() {
    return `The root package.json lists neither tsrs nor typescript, so init can't tell whether the Repo compiles with tsrs or tsc for ${Settings.asWritten("tsCompiler")}: add the one it builds with to the root's devDependencies, such as with vp add -D tsrs, and run init again`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A pattern for folders of AI docs that can't reach one in the Repo: it is
 * absolute, has a `..`, starts with `!`, or names only the root.
 *
 * **Details**
 *
 * `Model.decodeAiDocs` fails with it.
 *
 * @internal
 */
export class InvalidAiDocsPattern extends Schema.TaggedError<
  InvalidAiDocsPattern,
  { readonly brand: unique symbol }
>()("InvalidAiDocsPattern", {
  /** The pattern as it was given. */
  pattern: Schema.String,
}) {
  override get message() {
    return `${this.pattern} is not a pattern for a folder of AI docs — use one from the repo's root, such as ai-docs/*`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A Workspace pattern given for `rk` to manage that isn't one it can: the
 * workspace doesn't have it, or it has no wildcard, or it holds only repokit's
 * own templates.
 *
 * @internal
 */
export class UnmanageablePattern extends Schema.TaggedError<
  UnmanageablePattern,
  { readonly brand: unique symbol }
>()("UnmanageablePattern", {
  /** The pattern as it was given. */
  pattern: Schema.String,
  /** The Workspace patterns `rk` can manage. */
  available: Schema.Array(Schema.String),
}) {
  override get message() {
    const problem = `${this.pattern} is not a pattern rk can manage: it takes those in pnpm-workspace.yaml with a wildcard, but not repokit's own templates`;
    return this.available.length === 0
      ? `${problem}, and there are none to choose from`
      : `${problem}. Available: ${this.available.join(", ")}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * No directory at or above the start holds the file that marks a Repo root.
 *
 * @internal
 */
export class NoRepoRoot extends Schema.TaggedError<NoRepoRoot, { readonly brand: unique symbol }>()(
  "NoRepoRoot",
  {
    /** The file that marks a repo root. */
    marker: Schema.String,
    /** The directory the search started in. */
    start: Schema.String,
  },
) {
  override get message() {
    return `Could not find ${this.marker} in ${this.start} or any parent directory`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A template name that isn't one of the Repo's templates.
 *
 * **Details**
 *
 * Its message lists the templates there are.
 *
 * @internal
 */
export class UnknownTemplate extends Schema.TaggedError<
  UnknownTemplate,
  { readonly brand: unique symbol }
>()("UnknownTemplate", {
  /** The template name given. */
  template: Schema.String,
  /** The Repo's templates. */
  available: Schema.Array(Schema.String),
}) {
  override get message() {
    return `Unknown template ${this.template}. Available: ${this.available.join(", ")}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A folder given for a new package that no managed pattern puts one in.
 *
 * @internal
 */
export class UnmanagedFolder extends Schema.TaggedError<
  UnmanagedFolder,
  { readonly brand: unique symbol }
>()("UnmanagedFolder", {
  /** The folder as it was given. */
  folder: Schema.String,
  /** The folders a new package can go in, from the root. */
  available: Schema.Array(Schema.String),
}) {
  override get message() {
    return `${this.folder} is not a folder a new package can go in, by ${Settings.asWritten("workspaces")}. Available: ${this.available.join(", ")}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * An area's name that isn't lowercase and hyphenated.
 *
 * **Details**
 *
 * `Model.decodeAreaName` fails with it.
 *
 * @internal
 */
export class InvalidAreaName extends Schema.TaggedError<
  InvalidAreaName,
  { readonly brand: unique symbol }
>()("InvalidAreaName", {
  /** The name as it was given. */
  input: Schema.String,
}) {
  override get message() {
    return `${JSON.stringify(this.input)} is not a valid area name — use lowercase words joined by hyphens, e.g. client-work`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A name given for an area that no folder in `work/` is.
 *
 * **Details**
 *
 * Its message lists the areas there are.
 *
 * @internal
 */
export class UnknownArea extends Schema.TaggedError<
  UnknownArea,
  { readonly brand: unique symbol }
>()("UnknownArea", {
  /** The name as it was given. */
  areaName: Schema.String,
  /** The areas there are, by name. */
  available: Schema.Array(Schema.String),
}) {
  override get message() {
    const missing = `no area in work/ is named ${this.areaName}`;
    return this.available.length === 0
      ? `${missing}, and there are none`
      : `${missing}. Available: ${this.available.join(", ")}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * An area's purpose that is empty, or more than one line.
 *
 * **Details**
 *
 * `Model.decodeAreaPurpose` fails with it.
 *
 * @internal
 */
export class InvalidAreaPurpose extends Schema.TaggedError<
  InvalidAreaPurpose,
  { readonly brand: unique symbol }
>()("InvalidAreaPurpose", {}) {
  override get message() {
    return "The purpose must be one line saying what the area holds and when to open it";
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A directory that is already there, so `pkg add` or `ai-doc area add` won't
 * write into it.
 *
 * @internal
 */
export class AlreadyExists extends Schema.TaggedError<
  AlreadyExists,
  { readonly brand: unique symbol }
>()("AlreadyExists", {
  /** The directory that is already there. */
  dir: Schema.String,
}) {
  override get message() {
    return `${this.dir} already exists`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A package that other manifests still list as a dependency, so `pkg rm`
 * refuses it.
 *
 * @internal
 */
export class HasDependents extends Schema.TaggedError<
  HasDependents,
  { readonly brand: unique symbol }
>()("HasDependents", {
  /** The name of the package still depended on. */
  packageName: Schema.String,
  /** Each manifest that still lists it, and the dependency field it is in. */
  dependents: Schema.Array(Schema.Struct({ path: Schema.String, field: Schema.String })),
}) {
  override get message() {
    const list = this.dependents.map(({ path, field }) => `  ${path} (${field})`).join("\n");
    return `${this.packageName} is still a dependency. Remove it from these first:\n${list}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * The Repo has no settings file, which every command but `init` needs.
 *
 * @internal
 */
export class NotSetUp extends Schema.TaggedError<NotSetUp, { readonly brand: unique symbol }>()(
  "NotSetUp",
  {
    /** The settings file it looked for. */
    path: Schema.String,
    /** The command that sets the Repo up, such as `rk init`. */
    initCommand: Schema.String,
  },
) {
  override get message() {
    return `This repo isn't set up: ${this.path} doesn't exist. Run ${this.initCommand} first`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A settings file with a setting missing or malformed.
 *
 * @internal
 */
export class InvalidSettings extends Schema.TaggedError<
  InvalidSettings,
  { readonly brand: unique symbol }
>()("InvalidSettings", {
  /** The settings file. */
  path: Schema.String,
  /** What is wrong with it, and in which field, as the decoder reported it. */
  issue: Schema.String,
}) {
  override get message() {
    return `${this.path} doesn't hold valid settings: ${this.issue}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A package `pkg make-public` was asked to convert is already public.
 *
 * **Details**
 *
 * The planner raises it, and `pkg make-public` reports it as a success that
 * changes nothing.
 *
 * @internal
 */
export class RefusedAlreadyPublic extends Schema.TaggedError<
  RefusedAlreadyPublic,
  { readonly brand: unique symbol }
>()("RefusedAlreadyPublic", {
  /** The package's directory. */
  dir: Schema.String,
}) {
  override get message() {
    return `${this.dir} is already public`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A package can't be made public while it depends on private packages.
 *
 * @internal
 */
export class DependsOnPrivate extends Schema.TaggedError<
  DependsOnPrivate,
  { readonly brand: unique symbol }
>()("DependsOnPrivate", {
  /** The package's directory. */
  dir: Schema.String,
  /** The names of the private packages it depends on. */
  dependencies: Schema.Array(Schema.String),
}) {
  override get message() {
    return `${this.dir} depends on private packages, make them public first: ${this.dependencies.join(", ")}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A manifest with no `name` field, where the plan needs one.
 *
 * @internal
 */
export class MissingName extends Schema.TaggedError<
  MissingName,
  { readonly brand: unique symbol }
>()("MissingName", {
  /** The manifest's path. */
  path: Schema.String,
}) {
  override get message() {
    return `${this.path} has no "name" field`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A manifest that isn't JSON, or whose known fields have the wrong shape.
 *
 * @internal
 */
export class InvalidManifest extends Schema.TaggedError<
  InvalidManifest,
  { readonly brand: unique symbol }
>()("InvalidManifest", {
  /** The manifest's path. */
  path: Schema.String,
  /** What is wrong with it, as the decoder reported it. */
  issue: Schema.String,
}) {
  override get message() {
    return `${this.path} is not a valid manifest: ${this.issue}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A manifest's contents from its text, failing with `InvalidManifest`, naming
 * `path`, when it isn't a JSON object.
 *
 * @internal
 */
export const decodeManifestText = (text: string, path: string) =>
  Schema.decodeEffect(Schema.fromJsonString(Schema.JsonObject))(text).pipe(
    Effect.mapError((error) => new InvalidManifest({ path, issue: error.message })),
  );

const messageOf = (cause: unknown): string =>
  Predicate.isError(cause) ? cause.message : String(cause);

/**
 * A filesystem operation failed.
 *
 * **Details**
 *
 * Its message names what was being done, and to which path.
 *
 * @internal
 */
export class FileSystemFailed extends Schema.TaggedError<
  FileSystemFailed,
  { readonly brand: unique symbol }
>()("FileSystemFailed", {
  /** What was being done, such as `read` or `write`. */
  operation: Schema.String,
  /** The path it was being done to. */
  path: Schema.String,
  /** The platform's error. */
  cause: Schema.Defect(),
}) {
  override get message() {
    return `Failed to ${this.operation} ${this.path}: ${messageOf(this.cause)}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** `FileSystem`'s methods whose names don't read as what was being done. */
const OPERATIONS: Readonly<Record<string, string>> = { readFile: "read", writeFile: "write" };

/**
 * Names a filesystem failure from the Draft as every other one is named, so
 * Effect prints it.
 *
 * **When to use**
 *
 * Pipe a command's handler through it when it runs a planner or commits the
 * Draft, which fail with Effect's `PlatformError`.
 *
 * **Details**
 *
 * Any other failure passes through, as does one that names no path, such as a
 * rejected argument.
 *
 * @internal
 */
export const draftFailed = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.mapError(effect, (error) => {
    if (!PlatformError.isPlatformError(error) || error.reason._tag === "BadArgument") {
      return error;
    }
    const { method, pathOrDescriptor } = error.reason;
    return typeof pathOrDescriptor === "string"
      ? new FileSystemFailed({
          operation: OPERATIONS[method] ?? method,
          path: pathOrDescriptor,
          cause: error,
        })
      : error;
  });

/**
 * An error the compiler found in an example in a doc comment, at the line and
 * column of the source it came from.
 *
 * @internal
 */
export interface ExampleFailure {
  /** Absolute path of the source file. */
  readonly path: string;
  /** From 1. */
  readonly line: number;
  /** From 1. */
  readonly column: number;
  /** The compiler's code, such as `TS2322`. */
  readonly code: string;
  /** The compiler's message, continuation lines included. */
  readonly message: string;
}

/**
 * The Repo's compiler isn't installed, so a command that writes a public
 * package's `build` script, which runs it, refuses.
 *
 * @internal
 */
export class CompilerNotInstalled extends Schema.TaggedError<
  CompilerNotInstalled,
  { readonly brand: unique symbol }
>()("CompilerNotInstalled", {
  /** The compiler the settings name. */
  tsCompiler: Schema.String,
  /** The package that installs it, such as `typescript` for `tsc`. */
  installedBy: Schema.String,
}) {
  override get message() {
    return `A public package's build script runs the Repo's compiler, ${Settings.asWritten("tsCompiler", this.tsCompiler)}, which isn't in node_modules/.bin: add ${this.installedBy} to the root's devDependencies and run vp install, or change it with config --ts-compiler <tsc|tsrs>`;
  }

  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * The compiler `jsdoc check` ran failed without reporting an error it found,
 * such as one the Repo doesn't have installed.
 *
 * @internal
 */
export class CompilerFailed extends Schema.TaggedError<
  CompilerFailed,
  { readonly brand: unique symbol }
>()("CompilerFailed", {
  /** The compiler as it was given, such as `effect-tsgo tsrs`. */
  compiler: Schema.String,
  /** Its exit code. */
  exitCode: Schema.Int,
}) {
  override get message() {
    return `${this.compiler} exited ${this.exitCode} without reporting an error it found: is it installed? Pass another tsc-compatible compiler to jsdoc check after --, or change the Repo's with "tsCompiler" and "effectTsGo" in ${Settings.FILE}`;
  }

  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A name that no package in the places a command looks has as its
 * `package.json` name.
 *
 * @internal
 */
export class UnknownPackage extends Schema.TaggedError<
  UnknownPackage,
  { readonly brand: unique symbol }
>()("UnknownPackage", {
  /** The name given. */
  packageName: Schema.String,
  /** Where the command looked, such as `packages/*`. */
  where: Schema.String,
  /** The packages it could have been, each as `<name> (<path from the root>)`. */
  available: Schema.Array(Schema.String),
}) {
  override get message() {
    const missing = `no package in ${this.where} is named ${this.packageName}`;
    return this.available.length === 0
      ? `${missing}, and there are none to choose from`
      : `${missing}. Available: ${this.available.join(", ")}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A package named as a dependency that gives others nothing to use: its
 * `package.json` has neither `exports` nor `bin`.
 *
 * @internal
 */
export class NothingToUse extends Schema.TaggedError<
  NothingToUse,
  { readonly brand: unique symbol }
>()("NothingToUse", {
  /** The package's name. */
  packageName: Schema.String,
}) {
  override get message() {
    return `${this.packageName} can't be a dependency: its package.json has neither exports nor bin, so there is nothing to import or run; add one to it, or name a package that has one`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A package named as its own dependency.
 *
 * @internal
 */
export class SelfDependency extends Schema.TaggedError<
  SelfDependency,
  { readonly brand: unique symbol }
>()("SelfDependency", {
  /** The package's name. */
  packageName: Schema.String,
}) {
  override get message() {
    return `${this.packageName} can't depend on itself; name another package as the dependency`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A public package would depend on a private one in a field its consumers
 * install, which they can't, since a private package is never on npm.
 *
 * @internal
 */
export class PrivateDependency extends Schema.TaggedError<
  PrivateDependency,
  { readonly brand: unique symbol }
>()("PrivateDependency", {
  /** The public package's name. */
  target: Schema.String,
  /** The private package's name. */
  dependency: Schema.String,
}) {
  override get message() {
    return `${this.target} is public and ${this.dependency} is private; make ${this.dependency} public, or add it with --dev if only tests use it`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A dependency that would close a cycle through the fields builds follow,
 * which build references can't form.
 *
 * @internal
 */
export class DependencyCycle extends Schema.TaggedError<
  DependencyCycle,
  { readonly brand: unique symbol }
>()("DependencyCycle", {
  /** The package names around the cycle, the first repeated last. */
  cycle: Schema.Array(Schema.String),
}) {
  override get message() {
    return `${this.cycle.join(" -> ")} would be a cycle through dependencies and peerDependencies, which builds can't follow; move what they share into a package both depend on, or add it with --dev if only tests use it`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A dependency a package installs from npm rather than from the Repo, which
 * `dep add` and `dep rm` leave to the package manager.
 *
 * @internal
 */
export class InstalledFromNpm extends Schema.TaggedError<
  InstalledFromNpm,
  { readonly brand: unique symbol }
>()("InstalledFromNpm", {
  /** The package that lists it. */
  target: Schema.String,
  /** The dependency's name. */
  dependency: Schema.String,
  /** Its specifier, such as `^1.0.0`. */
  specifier: Schema.String,
  /** What was asked: adding it as a Repo dependency, or removing one. */
  operation: Schema.Literals(["add", "rm"]),
}) {
  override get message() {
    const installs = `${this.target} installs ${this.dependency} from npm (${this.specifier})`;
    return this.operation === "add"
      ? `${installs}; remove it with your package manager first`
      : `${installs}, not as a Repo dependency; remove it with your package manager`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A new public package named in a scope other than the Repo's public scope,
 * which every public package is named in: `pkg check` reports any other.
 *
 * @internal
 */
export class OutsidePublicScope extends Schema.TaggedError<
  OutsidePublicScope,
  { readonly brand: unique symbol }
>()("OutsidePublicScope", {
  /** The scope the name was given in. */
  given: Schema.String,
  /** The Repo's public scope. */
  scope: Schema.String,
  /** The package's name without a scope, which is its folder. */
  unscoped: Schema.String,
}) {
  override get message() {
    return `${this.given}/${this.unscoped} is outside the public scope ${this.scope}, which every public package is named in, as pkg check checks; name it ${this.scope}/${this.unscoped}, or change ${Settings.asWritten("publicScope")}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}
