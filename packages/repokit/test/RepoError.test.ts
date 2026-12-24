/**
 * What a run of `rk` in a test can't show: the trace Effect's runtime prints for
 * a defect. That `rk` meets one is tested in `commands.test.ts`.
 */
import { expect, it } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as PlatformError from "effect/PlatformError";
import * as RepoError from "#src/repo/RepoError";

/** The cause of `failure` in a span named `name`, which its trace then says. */
const failingIn = (name: string, failure: PlatformError.PlatformError) =>
  Effect.fail(failure).pipe(Effect.withSpan(name), Effect.sandbox, Effect.flip);

/** What `RepoError.fromPlatformError` makes of `cause`. */
const converted = (cause: Cause.Cause<PlatformError.PlatformError>) =>
  Effect.failCause(cause).pipe(RepoError.fromPlatformError, Effect.sandbox, Effect.flip);

const rejected = PlatformError.badArgument({ module: "FileSystem", method: "readFile" });
const refused = PlatformError.systemError({
  _tag: "PermissionDenied",
  module: "FileSystem",
  method: "readFile",
  pathOrDescriptor: "/repo/package.json",
});

it.effect("a platform error made a defect keeps the trace to where it failed", () =>
  Effect.gen(function* () {
    const cause = yield* converted(yield* failingIn("readManifest", rejected));
    expect(Cause.hasDies(cause)).toBe(true);
    expect(Cause.pretty(cause)).toContain("at readManifest");
  }),
);

it.effect("of two platform errors in a cause, converts both, each with its own trace", () =>
  Effect.gen(function* () {
    const manifest = yield* failingIn("readManifest", rejected);
    const settings = yield* failingIn("readSettings", refused);
    const cause = yield* Cause.combine(manifest, settings).pipe(converted);
    expect(cause.reasons.map((reason) => reason._tag)).toEqual(["Die", "Fail"]);
    expect(Cause.squash(cause)).toBeInstanceOf(RepoError.FileSystemFailed);
    const [first, second] = Cause.prettyErrors(cause).map((error) => error.stack);
    expect(first).toContain("at readManifest");
    expect(first).not.toContain("at readSettings");
    expect(second).toContain("at readSettings");
  }),
);
