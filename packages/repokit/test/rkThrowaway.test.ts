import { fileURLToPath } from "node:url";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";

/**
 * `scripts/rk-throwaway.sh`, run as `vpr rk:throwaway` runs it, on the `rk` that
 * `vpr build` wrote: what it shows of a run, and that nothing of the run is left.
 * What `rk` itself does is for its own tests.
 */

const SCRIPT = fileURLToPath(new URL("../scripts/rk-throwaway.sh", import.meta.url));

/** Runs `sh` on `args`, with a temp folder of its own, and gives what that folder holds afterwards. */
const sh = Effect.fnUntraced(function* (args: ReadonlyArray<string>) {
  const fs = yield* FileSystem.FileSystem;
  const temp = yield* fs.makeTempDirectoryScoped({ prefix: "repokit-throwaway-" });
  const ran = yield* ChildProcess.make("sh", args, {
    // The task runner sets FORCE_COLOR for `vpr test`, and rk would print colour.
    env: { TMPDIR: temp, FORCE_COLOR: undefined },
    extendEnv: true,
  });
  const ended = yield* Effect.all(
    {
      status: ran.exitCode,
      stdout: ran.stdout.pipe(Stream.decodeText(), Stream.mkString),
      stderr: ran.stderr.pipe(Stream.decodeText(), Stream.mkString),
    },
    { concurrency: "unbounded" },
  );
  return { ...ended, left: yield* fs.readDirectory(temp) };
});

const throwaway = (args: ReadonlyArray<string>) => sh([SCRIPT, ...args]);

layer(NodeServices.layer)((it) => {
  it.effect("shows the exit code, stdout and stderr of rk apart", () =>
    Effect.gen(function* () {
      const { status, stdout } = yield* throwaway(["pkg", "check"]);
      expect(stdout).toMatch(/^exit code: 0\n\n--- stdout\n.+\n\n--- stderr \(empty\)\n$/);
      expect(status).toBe(0);
    }),
  );

  it.effect(
    "breaks what --before breaks, in the Repo, before rk runs, and exits 0 though rk fails",
    () =>
      Effect.gen(function* () {
        const { status, stdout } = yield* throwaway([
          "--before",
          "chmod 000 package.json",
          "pkg",
          "check",
        ]);
        expect(stdout).toContain("exit code: 1\n\n--- stdout (empty)\n\n--- stderr\n");
        expect(stdout).toContain("Failed to read package.json: ");
        expect(status).toBe(0);
      }),
  );

  it.effect("runs rk where no Repo is set up, once --before removes its settings", () =>
    Effect.gen(function* () {
      const scopes = ["--private-scope", "@acme", "--public-scope", "@acme-public"];
      const { stdout } = yield* throwaway(["--before", "rm -r .rk", "init", ...scopes]);
      expect(stdout).toContain("exit code: 0\n");
      expect(stdout).toContain("[created] .rk/settings.json");
    }),
  );

  // In any folder of the Repo that is still there, `pkg check` passes.
  it.effect("runs rk from the folder --before leaves the shell in, though it is deleted", () =>
    Effect.gen(function* () {
      const before = 'mkdir gone && cd gone && rmdir "$PWD"';
      const { stdout } = yield* throwaway(["--before", before, "pkg", "check"]);
      expect(stdout).toContain("exit code: 1\n");
    }),
  );

  it.effect.each([
    { what: "fails", before: "echo looking && false" },
    { what: "exits, though with 0", before: "echo looking && exit 0" },
    { what: "isn't shell that parses", before: "echo looking\nif" },
  ])("runs no rk when --before $what, and says so", ({ before }) =>
    Effect.gen(function* () {
      const { left, status, stderr, stdout } = yield* throwaway(["--before", before, "--version"]);
      expect({ left, status, stdout }).toEqual({ left: [], status: 1, stdout: "" });
      expect(stderr).toContain("looking\n");
      expect(stderr).toContain("rk wasn't run: --before ");
    }),
  );

  it.effect("runs no rk when the temp folder is in this Repo, whose settings rk would find", () =>
    Effect.gen(function* () {
      const ended = yield* sh(["-c", 'TMPDIR=. sh "$0" pkg check', SCRIPT]);
      expect(ended).toMatchObject({ status: 1, stdout: "" });
      expect(ended.stderr).toContain("inside this Repo");
    }),
  );

  it.effect("leaves nothing in the temp folder, a folder made unreadable included", () =>
    Effect.gen(function* () {
      const before = "mkdir -p packages/a && chmod 000 package.json packages";
      const { left, stdout } = yield* throwaway(["--before", before, "--version"]);
      expect(stdout).toContain("exit code: 0\n");
      expect(left).toEqual([]);
    }),
  );

  it.effect("leaves nothing there when what reads its output stops early, as head does", () =>
    Effect.gen(function* () {
      const { left } = yield* sh(["-c", 'sh "$0" --version | true', SCRIPT]);
      expect(left).toEqual([]);
    }),
  );
});
