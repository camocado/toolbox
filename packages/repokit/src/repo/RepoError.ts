/**
 * The errors working in a Repo raises: reading the Repo, naming its packages, planning
 * changes to it, and the filesystem and processes underneath.
 *
 * Each is a plain `Schema.TaggedError` with a plain-text `message` built from
 * its fields, which it also gives as Effect's `userMessage`, so `Command.run`
 * prints it under its `ERROR` heading. All exit 1, Effect's default.
 */
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Filter from "effect/Filter";
import * as PlatformError from "effect/PlatformError";
import * as Predicate from "effect/Predicate";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as CliError from "effect/cli/CliError";
import * as Settings from "./Settings.ts";

const TypeId = "~@camocado/repokit/RepoError";

/**
 * How to write a valid package name, shown wherever a name is rejected:
 * at the prompt as well as after it.
 */
export const nameHint = "use lowercase kebab-case, e.g. my-package or @repo/my-package";

/**
 * A package name that isn't lowercase kebab-case.
 *
 * **Details**
 *
 * `Model.decodePackageName` fails with it.
 */
export class InvalidName extends Schema.TaggedError<InvalidName>(`${TypeId}/InvalidName`)(
  "InvalidName",
  {
    /** The name as it was given. */
    input: Schema.String,
  },
) {
  readonly [TypeId] = TypeId;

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
 */
export class InvalidScope extends Schema.TaggedError<InvalidScope>(`${TypeId}/InvalidScope`)(
  "InvalidScope",
  {
    /** The scope as it was given. */
    input: Schema.String,
  },
) {
  readonly [TypeId] = TypeId;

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
 */
export class NoCompilerListed extends Schema.TaggedError<NoCompilerListed>(
  `${TypeId}/NoCompilerListed`,
)("NoCompilerListed", {}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `The root package.json lists neither tsrs nor typescript, so init can't tell whether the Repo compiles with tsrs or tsc for ${Settings.asWritten({ key: "tsCompiler" })}: add the one it builds with to the root's devDependencies, such as with vp add -D tsrs, and run init again`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A root whose package manager lists no Workspace pattern, so it is no
 * monorepo, which is all `init` sets up.
 */
export class NoWorkspacePatterns extends Schema.TaggedError<NoWorkspacePatterns>(
  `${TypeId}/NoWorkspacePatterns`,
)("NoWorkspacePatterns", {
  /** The folder `init` was run in. */
  root: Schema.String,
  /** The command that sets a Repo up, such as `rk init`. */
  initCommand: Schema.String,
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.root} lists no workspace patterns, such as packages/*, and only a monorepo can be set up: add them where its package manager reads them, and run ${this.initCommand} again`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * `init` run in a folder inside a Repo that is already set up, where a
 * settings file would cut the folder off from it.
 */
export class InsideRepo extends Schema.TaggedError<InsideRepo>(`${TypeId}/InsideRepo`)(
  "InsideRepo",
  {
    /** The folder `init` was run in. */
    folder: Schema.String,
    /** The Repo's root. */
    root: Schema.String,
    /** The command that sets a Repo up, such as `rk init`. */
    initCommand: Schema.String,
  },
) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.folder} is inside the repo at ${this.root}, which is already set up. Run ${this.initCommand} there to change its settings`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A folder given for a new package that isn't one under `packages/` a
 * Workspace pattern puts one in.
 */
export class UnmanagedDir extends Schema.TaggedError<UnmanagedDir>(`${TypeId}/UnmanagedDir`)(
  "UnmanagedDir",
  {
    /** The folder as it was given. */
    dir: Schema.String,
    /** The folders offered for a new package, from the root. */
    available: Schema.Array(Schema.String),
  },
) {
  readonly [TypeId] = TypeId;

  override get message() {
    const available =
      this.available.length === 0 ? "" : `. Available: ${this.available.join(", ")}`;
    return `${this.dir} is not a folder a new package can go in: one under packages/ that a Workspace pattern reaches whatever the package's name${available}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A new package in a folder that a Workspace pattern keeps out of the Repo, so
 * the package manager would never list it.
 */
export class ExcludedDir extends Schema.TaggedError<ExcludedDir>(`${TypeId}/ExcludedDir`)(
  "ExcludedDir",
  {
    /** The folder the package would have. */
    dir: Schema.String,
    /** The pattern, as the Repo writes it. */
    pattern: Schema.String,
  },
) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `the Workspace pattern ${this.pattern} keeps ${this.dir} out of the Repo: give the package another name or folder, or change the pattern`;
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
 */
export class InvalidAreaName extends Schema.TaggedError<InvalidAreaName>(
  `${TypeId}/InvalidAreaName`,
)("InvalidAreaName", {
  /** The name as it was given. */
  input: Schema.String,
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${JSON.stringify(this.input)} is not a valid area name — use lowercase words joined by hyphens, e.g. client-work`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A router a command would add an entry to, or remove one from, that has no
 * block it can read: written by hand, or changed since. The command changes
 * nothing, and says what a block looks like.
 */
export class RouterUnreadable extends Schema.TaggedError<RouterUnreadable>(
  `${TypeId}/RouterUnreadable`,
)("RouterUnreadable", {
  /** The router, absolute. */
  file: Schema.String,
  /** What is wrong with its block, as `ai-doc check` says it. */
  problem: Schema.String,
  /** A block as it should be, to show. */
  example: Schema.String,
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.file} ${this.problem}, and rk adds and removes entries only inside one: put its entries in a block, like this, then run this again\n\n${this.example}`;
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
 */
export class UnknownArea extends Schema.TaggedError<UnknownArea>(`${TypeId}/UnknownArea`)(
  "UnknownArea",
  {
    /** The name as it was given. */
    areaName: Schema.String,
    /** The areas there are, by name. */
    available: Schema.Array(Schema.String),
  },
) {
  readonly [TypeId] = TypeId;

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
 */
export class InvalidAreaPurpose extends Schema.TaggedError<InvalidAreaPurpose>(
  `${TypeId}/InvalidAreaPurpose`,
)("InvalidAreaPurpose", {}) {
  readonly [TypeId] = TypeId;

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
 */
export class AlreadyExists extends Schema.TaggedError<AlreadyExists>(`${TypeId}/AlreadyExists`)(
  "AlreadyExists",
  {
    /** The directory that is already there. */
    dir: Schema.String,
  },
) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.dir} already exists`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A name another package of the Repo has, so `pkg add` won't give it to a
 * second one.
 */
export class NameTaken extends Schema.TaggedError<NameTaken>(`${TypeId}/NameTaken`)("NameTaken", {
  /** The name, scope included. */
  packageName: Schema.String,
  /** The directory of the package that has it. */
  dir: Schema.String,
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.packageName} is already the name of the package in ${this.dir}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A package that other manifests still list as a dependency, so `pkg rm`
 * refuses it.
 */
export class HasDependents extends Schema.TaggedError<HasDependents>(`${TypeId}/HasDependents`)(
  "HasDependents",
  {
    /** The name of the package still depended on. */
    packageName: Schema.String,
    /** Each manifest that still lists it, and the dependency field it is in. */
    dependents: Schema.Array(Schema.Struct({ path: Schema.String, field: Schema.String })),
  },
) {
  readonly [TypeId] = TypeId;

  override get message() {
    const list = this.dependents.map(({ path, field }) => `  ${path} (${field})`).join("\n");
    return `${this.packageName} is still a dependency. Remove it from these first:\n${list}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * No folder at or above the one a command was run in holds the settings file,
 * which marks a Repo's root and which every command but `init` needs.
 */
export class NotSetUp extends Schema.TaggedError<NotSetUp>(`${TypeId}/NotSetUp`)("NotSetUp", {
  /** The folder the command was run in. */
  start: Schema.String,
  /** The command that sets a Repo up, such as `rk init`. */
  initCommand: Schema.String,
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `Could not find ${Settings.FILE} in ${this.start} or any parent directory. Run ${this.initCommand} in the repo's root to set it up`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A settings file with a setting missing or malformed.
 */
export class InvalidSettings extends Schema.TaggedError<InvalidSettings>(
  `${TypeId}/InvalidSettings`,
)("InvalidSettings", {
  /** The settings file. */
  path: Schema.String,
  /** What is wrong with it, and in which field, as the decoder reported it. */
  issue: Schema.String,
}) {
  readonly [TypeId] = TypeId;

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
 */
export class RefusedAlreadyPublic extends Schema.TaggedError<RefusedAlreadyPublic>(
  `${TypeId}/RefusedAlreadyPublic`,
)("RefusedAlreadyPublic", {
  /** The package's directory. */
  dir: Schema.String,
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.dir} is already public`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A package can't be made public while its name has no scope, since the name
 * can be a word the Repo's files use for something else.
 */
export class NameWithoutScope extends Schema.TaggedError<NameWithoutScope>(
  `${TypeId}/NameWithoutScope`,
)("NameWithoutScope", {
  /** The package's name. */
  packageName: Schema.String,
  /** The Repo's private scope, which the package belongs in until it is public. */
  privateScope: Schema.String,
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.packageName} has no scope, and rk can't tell a name without one from an ordinary word in the files it renames; first rename the package by hand, to a name in the private scope, such as ${this.privateScope}/${this.packageName}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A package can't be made public while it depends on private packages.
 */
export class DependsOnPrivate extends Schema.TaggedError<DependsOnPrivate>(
  `${TypeId}/DependsOnPrivate`,
)("DependsOnPrivate", {
  /** The package's directory. */
  dir: Schema.String,
  /** The names of the private packages it depends on. */
  dependencies: Schema.Array(Schema.String),
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.dir} depends on private packages, make them public first: ${this.dependencies.join(", ")}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A package can't be made public while it depends on an app, which nothing may.
 */
export class DependsOnApp extends Schema.TaggedError<DependsOnApp>(`${TypeId}/DependsOnApp`)(
  "DependsOnApp",
  {
    /** The package's directory. */
    dir: Schema.String,
    /** The names of the apps it depends on. */
    dependencies: Schema.Array(Schema.String),
  },
) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.dir} depends on apps, which nothing may depend on: ${this.dependencies.join(", ")}; move what it uses into a package under packages/, and depend on that`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

const messageOf = (cause: unknown): string =>
  Predicate.isError(cause) ? cause.message : String(cause);

/**
 * A filesystem operation failed.
 *
 * **Details**
 *
 * Its message names what was being done, and to which path.
 */
export class FileSystemFailed extends Schema.TaggedError<FileSystemFailed>(
  `${TypeId}/FileSystemFailed`,
)("FileSystemFailed", {
  /** What was being done, such as `read` or `write`. */
  operation: Schema.String,
  /** The path it was being done to. */
  path: Schema.String,
  /** The platform's error. */
  cause: Schema.Defect(),
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `Failed to ${this.operation} ${this.path}: ${messageOf(this.cause)}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * `rk` can't find the files it ships, such as its templates, because Node can't
 * resolve its own `package.json`, which they are found through.
 *
 * **Details**
 *
 * Node resolves one that is missing, and fails on one it can't read, which its
 * error names.
 */
export class ShippedFilesNotFound extends Schema.TaggedError<ShippedFilesNotFound>(
  `${TypeId}/ShippedFilesNotFound`,
)("ShippedFilesNotFound", {
  /** Node's error. */
  cause: Schema.Defect(),
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `rk can't find the files it ships: ${messageOf(this.cause)}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** What a message calls some of `FileSystem`'s methods; it calls any other by its own name. */
const OPERATIONS: Readonly<Record<string, string>> = {
  // What `exists` calls.
  access: "stat",
  readDirectory: "read",
  readDirectoryEntries: "read",
  readFile: "read",
  realPath: "resolve",
  writeFile: "write",
};

/** Not `isPlatformError`, whose type can't say that no `PlatformError` is among the rest. */
const whenPlatformError = Filter.instanceOf(PlatformError.PlatformError);

/** `error` as a `FileSystemFailed`, or as a defect when there is no path to name. */
const namedOrDefect = (error: PlatformError.PlatformError) => {
  const { reason } = error;
  return reason._tag === "BadArgument" || typeof reason.pathOrDescriptor !== "string"
    ? Cause.makeDieReason(error)
    : Cause.makeFailReason(
        FileSystemFailed.make({
          operation: OPERATIONS[reason.method] ?? reason.method,
          path: reason.pathOrDescriptor,
          cause: error,
        }),
      );
};

/**
 * Turns Effect's `PlatformError` into `FileSystemFailed`, which Effect prints,
 * naming what was being done, and to which path, as the error has them.
 *
 * **When to use**
 *
 * Pipe a command's handler through it, since reading or changing files, through
 * the Draft or not, can fail with a `PlatformError`. A handler's pipe doesn't
 * reach what fails before it runs. `Rk.make` covers the Repo's services, and
 * anything else there needs its own.
 *
 * **Details**
 *
 * What it gives can't fail with a `PlatformError`: one that names no path, or
 * is a rejected argument, is a defect, since it is a mistake in `rk` or
 * something nobody foresaw. Any other failure passes through.
 */
export const fromPlatformError = <A, E, R>(effect: Effect.Effect<A, E, R>) =>
  Effect.catchCause(effect, (cause) => {
    const reasons = cause.reasons.map((reason) => {
      if (!Cause.isFailReason(reason)) return reason;
      const converted = Result.match(whenPlatformError(reason.error), {
        onSuccess: namedOrDefect,
        onFailure: Cause.makeFailReason,
      });
      // The annotations hold the trace to where it failed, which a new reason starts without.
      return converted.annotate(Cause.reasonAnnotations(reason));
    });
    return Effect.failCause(
      Cause.fromReasons<Exclude<E, PlatformError.PlatformError> | FileSystemFailed>(reasons),
    );
  });

/**
 * The Repo's compiler isn't installed, so a command that writes a public
 * package's `build` script, which runs it, refuses.
 */
export class CompilerNotInstalled extends Schema.TaggedError<CompilerNotInstalled>(
  `${TypeId}/CompilerNotInstalled`,
)("CompilerNotInstalled", {
  /** The compiler the settings name. */
  tsCompiler: Settings.TsCompiler,
  /** What to do: install it, or change the setting, naming the command with the CLI's own name. */
  fix: Schema.String,
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `A public Library's build script runs the Repo's compiler, ${Settings.asWritten({ key: "tsCompiler", value: this.tsCompiler })}, which isn't in node_modules/.bin: ${this.fix}`;
  }

  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * The compiler a check ran failed without reporting an error it found,
 * such as one the Repo doesn't have installed.
 */
export class CompilerFailed extends Schema.TaggedError<CompilerFailed>(`${TypeId}/CompilerFailed`)(
  "CompilerFailed",
  {
    /** The compiler as it was given, such as `effect-tsgo tsrs`. */
    compiler: Schema.String,
    /** Its exit code. */
    exitCode: Schema.Int,
    /** The check that ran it. */
    check: Schema.Literals(["jsdoc check", "dts check"]),
    /** What it says is wrong with the config rk gave it, each error's code and message. */
    errors: Schema.Array(Schema.String),
  },
) {
  readonly [TypeId] = TypeId;

  override get message() {
    // Only `jsdoc check` takes a compiler, and runs it through effect-tsgo.
    const fix =
      this.check === "jsdoc check"
        ? `pass another tsc-compatible compiler to jsdoc check after --, or change the Repo's with "tsCompiler" and "effectTsGo" in ${Settings.FILE}`
        : `change the Repo's with "tsCompiler" in ${Settings.FILE}`;
    return this.errors.length === 0
      ? `${this.compiler} exited ${this.exitCode} without reporting an error it found. See whether it runs, with vp exec ${this.compiler} --version, or ${fix}`
      : `${this.compiler} exited ${this.exitCode} on the config rk gave it: ${this.errors.join(" ")} Update it, or ${fix}`;
  }

  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A name that no package in the places a command looks has as its
 * `package.json` name.
 */
export class UnknownPackage extends Schema.TaggedError<UnknownPackage>(`${TypeId}/UnknownPackage`)(
  "UnknownPackage",
  {
    /** The name given. */
    packageName: Schema.String,
    /** Where the command looked, such as `packages/*`. */
    where: Schema.String,
    /** The packages it could have been, each as `<name> (<path from the root>)`. */
    available: Schema.Array(Schema.String),
  },
) {
  readonly [TypeId] = TypeId;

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
 */
export class NothingToUse extends Schema.TaggedError<NothingToUse>(`${TypeId}/NothingToUse`)(
  "NothingToUse",
  {
    /** The package's name. */
    packageName: Schema.String,
  },
) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.packageName} can't be a dependency: its package.json has neither exports nor bin, so there is nothing to import or run; add one to it, or name a package that has one`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * An app named as a dependency, which nothing may depend on.
 */
export class AppDependency extends Schema.TaggedError<AppDependency>(`${TypeId}/AppDependency`)(
  "AppDependency",
  {
    /** The app's name. */
    packageName: Schema.String,
  },
) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.packageName} can't be a dependency: it is an app, under apps/, and nothing may depend on one; move what others need into a package under packages/, and name that`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A package named as its own dependency.
 */
export class SelfDependency extends Schema.TaggedError<SelfDependency>(`${TypeId}/SelfDependency`)(
  "SelfDependency",
  {
    /** The package's name. */
    packageName: Schema.String,
  },
) {
  readonly [TypeId] = TypeId;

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
 */
export class PrivateDependency extends Schema.TaggedError<PrivateDependency>(
  `${TypeId}/PrivateDependency`,
)("PrivateDependency", {
  /** The public package's name. */
  target: Schema.String,
  /** The private package's name. */
  dependency: Schema.String,
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.target} is public and ${this.dependency} is private; make ${this.dependency} public, or add it with --dev if only tests use it`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A dependency that would close a cycle through the fields `vp run -r build`
 * orders packages by, `devDependencies` included, which stops it.
 */
export class DependencyCycle extends Schema.TaggedError<DependencyCycle>(
  `${TypeId}/DependencyCycle`,
)("DependencyCycle", {
  /** The package names around the cycle, the first repeated last. */
  cycle: Schema.Array(Schema.String),
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.cycle.join(" -> ")} would be a cycle through dependencies, devDependencies or peerDependencies, which stops vp run -r build once one of them has a build script; move what they share into a package both depend on`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A dependency a package installs from npm, or from the disk, rather than as a
 * Repo dependency, which `dep add` and `dep rm` leave to the package manager.
 */
export class NotRepoDependency extends Schema.TaggedError<NotRepoDependency>(
  `${TypeId}/NotRepoDependency`,
)("NotRepoDependency", {
  /** The package that lists it. */
  target: Schema.String,
  /** The dependency's name. */
  dependency: Schema.String,
  /** Its specifier, such as `^1.0.0` or `link:../core`. */
  specifier: Schema.String,
  /** What was asked: adding it as a Repo dependency, or removing one. */
  operation: Schema.Literals(["add", "rm"]),
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    const from = /^(link|file):/.test(this.specifier) ? "the disk" : "npm";
    const installs = `${this.target} installs ${this.dependency} from ${from} (${this.specifier})`;
    return this.operation === "add"
      ? `${installs}; remove it with your package manager first`
      : `${installs}, not as a Repo dependency; remove it with your package manager`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A new package named in a scope other than the one the Repo names packages of
 * its visibility in: `pkg check` reports any other.
 */
export class OutsideScope extends Schema.TaggedError<OutsideScope>(`${TypeId}/OutsideScope`)(
  "OutsideScope",
  {
    /** The scope the name was given in. */
    given: Schema.String,
    /** The Repo's scope for it. */
    scope: Schema.String,
    /** The package's name without a scope, which is its folder. */
    unscoped: Schema.String,
    /** Whether it was to be published. */
    visibility: Schema.Literals(["public", "private"]),
  },
) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.given}/${this.unscoped} is outside the ${this.visibility} scope ${this.scope}, which every ${this.visibility} package under packages/ is named in, as pkg check checks; name it ${this.scope}/${this.unscoped}, or change ${Settings.asWritten({ key: Settings.SCOPE_SETTING[this.visibility] })}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}
