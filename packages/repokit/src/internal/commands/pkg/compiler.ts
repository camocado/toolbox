/**
 * The check the commands that write a public package's `build` script run
 * first: the compiler that script runs is installed.
 */
import { Effect } from "effect";
import * as Ask from "@camocado/clikit/Ask";
import * as Repo from "../../repo/repo.ts";
import * as RepoError from "../../repo/repo-error.ts";
import * as Settings from "../../repo/settings.ts";
import * as TsCompiler from "../../repo/ts-compiler.ts";

/**
 * Fails with `RepoError.CompilerNotInstalled` when the Repo's compiler isn't
 * in its `node_modules/.bin`. Only the compiler: the build never runs
 * effect-tsgo.
 *
 * @internal
 */
export const requireInstalled = Effect.gen(function* () {
  const repo = yield* Repo.Repo;
  const { tsCompiler } = yield* Settings.Current;
  const [missing] = yield* repo.missingTools([TsCompiler.compiler(tsCompiler)]);
  if (missing !== undefined) {
    const cli = yield* Ask.CommandTree;
    return yield* new RepoError.CompilerNotInstalled({
      tsCompiler,
      fix: TsCompiler.fix({ cli: cli.name, tool: missing }),
    });
  }
}).pipe(Effect.withSpan("PkgCompiler.requireInstalled"));
