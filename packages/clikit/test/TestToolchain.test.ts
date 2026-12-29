import { describe, expect, layer } from "@effect/vitest";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as CliKit from "@camocado/clikit/CliKit";
import * as CliKitError from "@camocado/clikit/CliKitError";
import * as Draft from "@camocado/clikit/Draft";
import * as Formatter from "@camocado/clikit/repo/Formatter";
import * as PackageManager from "@camocado/clikit/repo/PackageManager";
import * as TestFileSystem from "@camocado/clikit/testing/TestFileSystem";
import * as TestToolchain from "@camocado/clikit/testing/TestToolchain";

/** A Repo in memory of `files`, by path from its root, on the tools `options` describes. */
const repoOf = (options: TestToolchain.Options, files: Readonly<Record<string, string>> = {}) =>
  Layer.merge(TestToolchain.layer(options), Layer.fresh(Draft.layerFileSystem)).pipe(
    Layer.provideMerge(
      TestFileSystem.layer({
        files: Object.fromEntries(
          Object.entries(files).map(([file, text]) => [`/repo/${file}`, text]),
        ),
      }),
    ),
    Layer.provide(Layer.succeed(CliKit.Root, "/repo")),
  );

/** Runs `effect` on a Toolchain whose tools print `ok`. */
const onToolchain = Effect.provide(
  repoOf({
    packages: ["packages/a"],
    exec: () => Effect.succeed({ output: "ok", exitCode: 0 }),
  }),
  { local: true },
);

/** Formats `files` with the Repo's formatter. */
const format = (files: ReadonlyArray<string>) =>
  Formatter.Formatter.use((formatter) => formatter.format(files));

const exited = (command: string) => CliKitError.ProcessExited.make({ command, exitCode: 1 });

layer(Path.layer)("TestToolchain", (it) => {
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

  it.effect("answers a tool with what the test says", () =>
    Effect.gen(function* () {
      const packageManager = yield* PackageManager.PackageManager;
      expect(yield* packageManager.exec(["tsrs", "-p", "."])).toEqual({
        output: "ok",
        exitCode: 0,
      });
    }).pipe(onToolchain),
  );

  it.effect("gives a tool the disk the test runs on", () => {
    const cat: TestToolchain.Exec = ([, file = ""]) =>
      FileSystem.FileSystem.use((fs) => fs.readFileString(file)).pipe(
        Effect.map((output) => ({ output, exitCode: 0 })),
        Effect.orDie,
      );
    return Effect.gen(function* () {
      const packageManager = yield* PackageManager.PackageManager;
      expect((yield* packageManager.exec(["cat", "/repo/a.md"])).output).toBe("# A");
    }).pipe(Effect.provide(repoOf({ exec: cat }, { "a.md": "# A" })));
  });

  it.effect("dies naming the command when a test runs a tool it gave no answer for", () =>
    Effect.gen(function* () {
      const packageManager = yield* PackageManager.PackageManager;
      const exit = yield* Effect.exit(packageManager.exec(["tsrs", "-p", "."]));
      expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true);
      expect(String(Exit.isFailure(exit) && Cause.squash(exit.cause))).toContain("tsrs -p .");
    }).pipe(Effect.provide(repoOf({}))),
  );

  it.effect("lists the root and each package it is given", () =>
    Effect.gen(function* () {
      const packageManager = yield* PackageManager.PackageManager;
      expect(yield* packageManager.packages).toEqual(["/repo", "/repo/packages/a"]);
    }).pipe(onToolchain),
  );

  it.effect("counts the listings", () =>
    Effect.gen(function* () {
      const packageManager = yield* PackageManager.PackageManager;
      const { timesListed } = yield* TestToolchain.TestToolchain;
      expect(yield* timesListed).toBe(0);
      yield* packageManager.packages;
      yield* packageManager.packages;
      expect(yield* timesListed).toBe(2);
    }).pipe(onToolchain),
  );

  describe("reads from the Repo's files, as pnpm does,", () => {
    const files = {
      "package.json": '{ "devDependencies": { "effect": "catalog:" } }',
      "pnpm-workspace.yaml": [
        "packages:",
        "  - libs/*",
        "catalog:",
        "  effect: 4.2.1",
        "overrides:",
        "  effect: $effect",
        "",
      ].join("\n"),
      "node_modules/.bin/tsc": "",
    };
    const file = "/repo/pnpm-workspace.yaml";

    it.effect("its Workspace patterns, as the run has left them", () =>
      Effect.gen(function* () {
        const packageManager = yield* PackageManager.PackageManager;
        const draft = yield* Draft.Draft;
        expect(yield* packageManager.patterns).toEqual(["libs/*"]);
        yield* draft.writeFileString(file, "packages: [apps/*]");
        expect(yield* packageManager.patterns).toEqual(["apps/*"]);
      }).pipe(Effect.provide(repoOf({}, files))),
    );

    it.effect("its catalogs", () =>
      Effect.gen(function* () {
        const { catalogs } = yield* PackageManager.PackageManager;
        expect(yield* catalogs).toEqual({ file, entries: { default: { effect: "4.2.1" } } });
      }).pipe(Effect.provide(repoOf({}, files))),
    );

    it.effect("what its overrides come to", () =>
      Effect.gen(function* () {
        const { overrides } = yield* PackageManager.PackageManager;
        expect(yield* overrides).toEqual({ file, entries: { effect: "4.2.1" } });
      }).pipe(Effect.provide(repoOf({}, files))),
    );

    it.effect("which tools are installed", () =>
      Effect.gen(function* () {
        const packageManager = yield* PackageManager.PackageManager;
        expect(yield* packageManager.isInstalled("tsc")).toBe(true);
        expect(yield* packageManager.isInstalled("tsrs")).toBe(false);
      }).pipe(Effect.provide(repoOf({}, files))),
    );
  });

  it.layer(repoOf({}, { "node_modules/.bin/tsc": "" }))("in a block that has one already", (it) => {
    it.effect("reads the files it is given", () =>
      Effect.gen(function* () {
        // Read from the disk, not through the Draft, which each Repo has its own of anyway.
        const installed = PackageManager.PackageManager.use(({ isInstalled }) =>
          Effect.all({ tsc: isInstalled("tsc"), tsrs: isInstalled("tsrs") }),
        );
        const inner = repoOf({}, { "node_modules/.bin/tsrs": "" });
        expect({
          outer: yield* installed,
          inner: yield* installed.pipe(Effect.provide(inner)),
        }).toEqual({ outer: { tsc: true, tsrs: false }, inner: { tsc: false, tsrs: true } });
      }),
    );
  });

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
