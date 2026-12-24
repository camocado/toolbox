import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, layer } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as CliKitError from "@camocado/clikit/CliKitError";
import * as Formatter from "@camocado/clikit/repo/Formatter";
import * as PackageManager from "@camocado/clikit/repo/PackageManager";
import * as TestToolchain from "./utils/testToolchain.ts";

/** Runs `effect` on a Toolchain whose tools print `ok`. */
const onToolchain = Effect.provide(
  TestToolchain.layer({
    root: "/repo",
    members: [".", "packages/a"],
    exec: () => Effect.succeed({ output: "ok", exitCode: 0 }),
  }),
  { local: true },
);

/** Formats `files` with the Repo's formatter. */
const format = (files: ReadonlyArray<string>) =>
  Formatter.Formatter.use((formatter) => formatter.format(files));

const exited = (command: string) => CliKitError.ProcessExited.make({ command, exitCode: 1 });

layer(NodeServices.layer)("TestToolchain", (it) => {
  it.effect("records tools, installs and formats in one list, in the order they ran", () =>
    Effect.gen(function* () {
      const packageManager = yield* PackageManager.PackageManager;
      yield* format(["/repo/a.ts"]);
      yield* packageManager.exec(["tsrs", "-p", "."]);
      yield* packageManager.install;
      yield* packageManager.exec(["tsc"]);
      expect(yield* (yield* TestToolchain.TestToolchain).ran).toEqual([
        TestToolchain.ToolCall.Format({ files: ["/repo/a.ts"] }),
        TestToolchain.ToolCall.Exec({ tool: ["tsrs", "-p", "."] }),
        TestToolchain.ToolCall.Install(),
        TestToolchain.ToolCall.Exec({ tool: ["tsc"] }),
      ]);
    }).pipe(onToolchain),
  );

  it.effect("answers a tool with what the test says, under the command it was run as", () =>
    Effect.gen(function* () {
      const packageManager = yield* PackageManager.PackageManager;
      expect(yield* packageManager.exec(["tsrs", "-p", "."])).toEqual({
        command: "tsrs -p .",
        output: "ok",
        exitCode: 0,
      });
    }).pipe(onToolchain),
  );

  it.effect("dies naming the command when a test runs a tool it gave no answer for", () =>
    Effect.gen(function* () {
      const packageManager = yield* PackageManager.PackageManager;
      const exit = yield* Effect.exit(packageManager.exec(["tsrs", "-p", "."]));
      expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true);
      expect(String(Exit.isFailure(exit) && Cause.squash(exit.cause))).toContain("tsrs -p .");
    }).pipe(Effect.provide(TestToolchain.layer({ root: "/repo" }))),
  );

  describe("fails once, as the test says, and then works", () => {
    it.effect("a listing", () =>
      Effect.gen(function* () {
        const packageManager = yield* PackageManager.PackageManager;
        const error = exited("vp pm ls");
        yield* TestToolchain.failNext(TestToolchain.Failure.Packages({ error }));
        expect(yield* Effect.flip(packageManager.packages)).toBe(error);
        expect(yield* packageManager.packages).toEqual(["/repo", "/repo/packages/a"]);
      }).pipe(onToolchain),
    );

    it.effect("an install, recorded both times", () =>
      Effect.gen(function* () {
        const packageManager = yield* PackageManager.PackageManager;
        const error = exited("vp install");
        yield* TestToolchain.failNext(TestToolchain.Failure.Install({ error }));
        expect(yield* Effect.flip(packageManager.install)).toBe(error);
        yield* packageManager.install;
        const { Install } = TestToolchain.ToolCall;
        expect(yield* (yield* TestToolchain.TestToolchain).ran).toEqual([Install(), Install()]);
      }).pipe(onToolchain),
    );

    it.effect("a format", () =>
      Effect.gen(function* () {
        const error = exited("vp fmt");
        yield* TestToolchain.failNext(TestToolchain.Failure.Format({ error }));
        expect(yield* Effect.flip(format(["/repo/a.ts"]))).toBe(error);
        yield* format(["/repo/a.ts"]);
      }).pipe(onToolchain),
    );

    it.effect("a tool", () =>
      Effect.gen(function* () {
        const packageManager = yield* PackageManager.PackageManager;
        const error = CliKitError.ProcessNotStarted.make({ command: "tsrs", cause: "ENOENT" });
        yield* TestToolchain.failNext(TestToolchain.Failure.Exec({ error }));
        expect(yield* Effect.flip(packageManager.exec(["tsrs"]))).toBe(error);
        expect((yield* packageManager.exec(["tsrs"])).output).toBe("ok");
      }).pipe(onToolchain),
    );

    it.effect("only what it was set on, leaving the others to work", () =>
      Effect.gen(function* () {
        const packageManager = yield* PackageManager.PackageManager;
        const error = exited("vp install");
        yield* TestToolchain.failNext(TestToolchain.Failure.Install({ error }));
        yield* packageManager.packages;
        yield* packageManager.exec(["tsrs"]);
        yield* format(["/repo/a.ts"]);
        expect(yield* Effect.flip(packageManager.install)).toBe(error);
      }).pipe(onToolchain),
    );
  });
});
