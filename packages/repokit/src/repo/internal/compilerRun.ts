/**
 * A run of the Repo's compiler on one `tsconfig.json`, and the errors it
 * reports.
 */
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Toolchain from "@camocado/clikit/repo/Toolchain";
import type * as RepoError from "../RepoError.ts";
import type * as TsCompiler from "../TsCompiler.ts";

const located = /^(.+)\((\d+),(\d+)\): error (TS\d+): (.*)$/;
const unlocated = /^error (TS\d+): (.*)$/;

/**
 * The errors in `output`, the compiler's report under `--pretty false`, in
 * its order. One naming no file is put on `project`.
 *
 * @internal
 */
export const errorsIn = (options: {
  readonly output: string;
  /** A path as the compiler printed it, made absolute. */
  readonly resolve: (file: string) => string;
  readonly project: string;
}): ReadonlyArray<RepoError.CompilerError> => {
  const errors: Array<RepoError.CompilerError> = [];
  for (const line of options.output.split("\n")) {
    const at = located.exec(line);
    const bare = at === null ? unlocated.exec(line) : null;
    if (at !== null) {
      const [, file = "", row = "1", column = "1", code = "", message = ""] = at;
      const path = options.resolve(file);
      errors.push({ path, line: Number(row), column: Number(column), code, message });
    } else if (bare !== null) {
      const [, code = "", message = ""] = bare;
      errors.push({ path: options.project, line: 1, column: 1, code, message });
    } else if (/^\s/.test(line) && line.trim() !== "") {
      const last = errors.pop();
      if (last !== undefined) errors.push({ ...last, message: `${last.message}\n${line}` });
    }
  }
  return errors;
};

/**
 * Runs `compiler` on the config at `project`, and gives its exit code and the
 * errors it reported.
 *
 * @internal
 */
export const run = Effect.fn("CompilerRun.run")(function* (options: {
  /** The Repo's root, absolute, which the compiler runs in. */
  readonly root: string;
  readonly compiler: TsCompiler.CompilerCommand;
  /** Absolute path of the `tsconfig.json`. */
  readonly project: string;
}) {
  const { root, compiler, project } = options;
  const path = yield* Path.Path;
  const toolchain = yield* Toolchain.Toolchain;
  const { output, exitCode } = yield* toolchain.exec([
    ...compiler,
    "-p",
    project,
    "--pretty",
    "false",
  ]);
  const errors = errorsIn({ output, resolve: (file) => path.resolve(root, file), project });
  return { exitCode, errors };
});
