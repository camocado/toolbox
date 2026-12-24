/**
 * What a run of `rk` in a test can't show: the trace Effect's runtime prints for
 * a defect. That `rk` meets one is tested in `commands.test.ts`.
 */
import { expect, it } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as PlatformError from "effect/PlatformError";
import * as RepoError from "#src/repo/RepoError";

it.effect("a platform error made a defect keeps the trace to where it failed", () =>
  Effect.gen(function* () {
    const readManifest = Effect.fn("readManifest")(() =>
      Effect.fail(PlatformError.badArgument({ module: "FileSystem", method: "readFile" })),
    );
    const exit = yield* readManifest().pipe(RepoError.fromPlatformError, Effect.exit);
    expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true);
    expect(Exit.isFailure(exit) && Cause.pretty(exit.cause)).toContain("at readManifest");
  }),
);
