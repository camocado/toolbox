/**
 * The check `pkg add` and `pkg make-public` make of a Library that is to be
 * public, as soon as they know it is one: the compiler its `build` script runs
 * is installed. A CLI's runs Vite+ Pack.
 */
import * as Effect from "effect/Effect";
import * as Ask from "@camocado/clikit/Ask";
import * as PackageManager from "@camocado/clikit/repo/PackageManager";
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
  const { tsCompiler } = yield* Settings.Current;
  const packageManager = yield* PackageManager.PackageManager;
  const tool = TsCompiler.compiler(tsCompiler);
  if (!(yield* packageManager.isInstalled(tool.bin).pipe(RepoError.fromPlatformError))) {
    const cli = yield* Ask.CommandTree;
    return yield* RepoError.CompilerNotInstalled.make({
      tsCompiler,
      fix: TsCompiler.fix({ cli: cli.name, tool }),
    });
  }
}).pipe(Effect.withSpan("PkgCompiler.requireInstalled"));
