/**
 * The check `pkg add`, for a public package, and `pkg make-public` run before
 * they ask anything: the compiler a public package's `build` script runs is
 * installed. Each declares it on the command, so it runs before the handler.
 */
import * as Effect from "effect/Effect";
import * as Ask from "@camocado/clikit/Ask";
import * as Repo from "../../../repo/Repo.ts";
import * as RepoError from "../../../repo/RepoError.ts";
import * as Settings from "../../../repo/Settings.ts";
import * as TsCompiler from "../../../repo/TsCompiler.ts";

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
    return yield* RepoError.CompilerNotInstalled.make({
      tsCompiler,
      fix: TsCompiler.fix({ cli: cli.name, tool: missing }),
    });
  }
}).pipe(Effect.withSpan("PkgCompiler.requireInstalled"));
