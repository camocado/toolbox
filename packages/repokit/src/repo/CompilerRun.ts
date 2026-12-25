/**
 * One run of the Repo's compiler for a check, on a `tsconfig.json` the check
 * gives it, and the errors it reports. The config is written to a folder of its
 * own, which goes when the run ends.
 */
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import type * as PlatformError from "effect/PlatformError";
import type * as Findings from "@camocado/clikit/Findings";
import * as PackageManager from "@camocado/clikit/repo/PackageManager";
import * as RepoError from "./RepoError.ts";
import type * as TsCompiler from "./TsCompiler.ts";

/**
 * An error the compiler found, at its line and column. One in an example in a
 * doc comment is at those of the source it came from.
 */
export interface CompilerError {
  /** Absolute path of the file. */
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
 * An error as a check reports it: where it is, and the compiler's code and
 * message. How it is fixed is the check's to say.
 */
export const asFinding = (options: {
  readonly error: CompilerError;
  readonly fix: Findings.Reported["fix"];
}): Findings.Reported => {
  const { path, line, column, code, message } = options.error;
  return {
    location: `${path}:${line}:${column}`,
    problem: `${code} ${message}`,
    fix: options.fix,
  };
};

const located = /^(.+)\((\d+),(\d+)\): (?:error|warning) (TS\d+): (.*)$/;
const unlocated = /^(?:error|warning) (TS\d+): (.*)$/;

/**
 * The errors in `output`, the compiler's report under `--pretty false`, in
 * its order, and the warnings, on which effect-tsgo fails too. One naming no
 * file is put on `project`.
 *
 * @internal
 */
export const errorsIn = Effect.fnUntraced(function* (options: {
  readonly output: string;
  /** The folder the compiler ran in, absolute, which a path it printed may start from. */
  readonly root: string;
  readonly project: string;
}) {
  const { output, root, project } = options;
  const path = yield* Path.Path;
  const errors: Array<CompilerError> = [];
  for (const line of output.split(/\r?\n/)) {
    const at = located.exec(line);
    const bare = at === null ? unlocated.exec(line) : null;
    if (at !== null) {
      const [, file = "", row = "1", column = "1", code = "", message = ""] = at;
      errors.push({
        path: path.resolve(root, file),
        line: Number(row),
        column: Number(column),
        code,
        message,
      });
    } else if (bare !== null) {
      const [, code = "", message = ""] = bare;
      errors.push({ path: project, line: 1, column: 1, code, message });
    } else if (/^\s/.test(line) && line.trim() !== "") {
      const last = errors.pop();
      if (last !== undefined) errors.push({ ...last, message: `${last.message}\n${line}` });
    }
  }
  return errors;
});

/**
 * What the compiler reported.
 */
export interface Report {
  /** The folder the run wrote its files to, absolute: gone by now, but the errors in them name it. */
  readonly folder: string;
  /** The `tsconfig.json` in it, absolute. */
  readonly project: string;
  /** The compiler's exit code. */
  readonly exitCode: number;
  /** The errors, in the compiler's order. */
  readonly errors: ReadonlyArray<CompilerError>;
}

/** Names a filesystem failure in our own words, for where they say more than the error does. */
const fileSystemFailed =
  ({ operation, path }: { readonly operation: string; readonly path: string }) =>
  <A, R>(effect: Effect.Effect<A, PlatformError.PlatformError, R>) =>
    Effect.mapError(effect, (cause) => RepoError.FileSystemFailed.make({ operation, path, cause }));

/** Names a failed write in the system's own temporary folder, where the path the error has says nothing. */
const inSystemTemp = fileSystemFailed({ operation: "write", path: "the system's temp folder" });

/** The compiler failed and named no error, so it isn't one it found. */
const failedSilently = ({ exitCode, errors }: Report) => exitCode !== 0 && errors.length === 0;

/**
 * Writes `files` and `tsconfig` to a temporary folder, runs `compiler` on them,
 * and gives what it reported. Fails with `RepoError.CompilerFailed` when the
 * compiler failed rather than found errors.
 */
export const run = Effect.fn("CompilerRun.run")(function* (options: {
  /** The Repo's root, absolute, which the compiler runs in. */
  readonly root: string;
  readonly compiler: TsCompiler.CompilerCommand;
  /** The check it runs for, which a failure names. */
  readonly check: RepoError.CompilerFailed["check"];
  /** The folder to make the temporary one in, absolute: the system's own unless given. */
  readonly directory?: string;
  /** What the temporary folder's name starts with. */
  readonly prefix: string;
  /** The text of each file to write beside the config, by name. */
  readonly files: Readonly<Record<string, string>>;
  /** The config, whose relative paths start from the temporary folder. */
  readonly tsconfig: object;
  /** Whether the compiler failed, for a check that can tell more than that it named no error. */
  readonly failed?: (report: Report) => boolean;
}) {
  const { root, compiler, check, directory, prefix, failed = failedSilently } = options;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const packageManager = yield* PackageManager.PackageManager;
  const folder = yield* directory === undefined
    ? // Resolved, as the compiler reports it: on macOS the temp folder is behind a symlink.
      Effect.flatMap(fs.makeTempDirectoryScoped({ prefix }), fs.realPath).pipe(inSystemTemp)
    : fs
        .makeTempDirectoryScoped({ directory, prefix })
        // The error's own path ends in the prefix alone, which is no folder's name.
        .pipe(fileSystemFailed({ operation: "write", path: directory }));
  const project = path.join(folder, "tsconfig.json");
  const texts = { ...options.files, "tsconfig.json": JSON.stringify(options.tsconfig, null, 2) };
  for (const [name, text] of Object.entries(texts)) {
    const write = fs.writeFileString(path.join(folder, name), text);
    yield* directory === undefined ? inSystemTemp(write) : write;
  }
  const { output, exitCode } = yield* packageManager.exec([
    ...compiler,
    "-p",
    project,
    "--pretty",
    "false",
  ]);
  // What a compiler that passes says besides is no error.
  const errors = exitCode === 0 ? [] : yield* errorsIn({ output, root, project });
  const report: Report = { folder, project, exitCode, errors };
  if (failed(report)) {
    return yield* RepoError.CompilerFailed.make({
      compiler: compiler.join(" "),
      exitCode,
      check,
      errors: errors
        .filter((error) => error.path === project)
        .map(({ code, message }) => `${code} ${message}`),
    });
  }
  return report;
}, Effect.scoped);
