import { fileURLToPath } from "node:url";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";

/**
 * The `rk` that `vpr build` wrote, installed in a folder of its own and run as a
 * process: what stops it before a command starts, which a command test, given
 * its services, never meets.
 */

const REPOKIT = fileURLToPath(new URL("..", import.meta.url));

/** Installs `rk` in a new folder. Its bundle holds its dependencies, so these alone run as an install does. */
const install = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.realPath(yield* fs.makeTempDirectoryScoped({ prefix: "repokit-entry-" }));
  const installed = path.join(root, "node_modules/@camocado/repokit");
  yield* fs.makeDirectory(installed, { recursive: true });
  yield* Effect.forEach(["bin", "dist", "templates", "package.json"], (name) =>
    fs.copy(path.join(REPOKIT, name), path.join(installed, name)),
  );
  yield* fs.makeDirectory(path.join(root, ".rk"));
  yield* fs.writeFileString(
    path.join(root, ".rk/settings.json"),
    '{ "privateScope": "@acme", "publicScope": "@acme-public", "tsCompiler": "tsrs", "effectTsGo": false }',
  );
  return { root, manifest: path.join(installed, "package.json") };
});

/** Runs `before` in the shell at `root`, then `rk` on `args` from the folder it leaves the shell in. */
const rk = Effect.fnUntraced(function* (options: {
  readonly root: string;
  readonly before: string;
  readonly args: ReadonlyArray<string>;
}) {
  const path = yield* Path.Path;
  const bin = path.join(options.root, "node_modules/@camocado/repokit/bin/bin.mjs");
  const ran = yield* ChildProcess.make(
    "sh",
    ["-c", `${options.before} && exec "$@"`, "sh", process.execPath, bin, ...options.args],
    {
      cwd: options.root,
      // The task runner sets FORCE_COLOR for `vpr test`, and rk would print colour.
      env: { FORCE_COLOR: undefined },
      extendEnv: true,
    },
  );
  return yield* Effect.all(
    {
      status: ran.exitCode,
      stdout: ran.stdout.pipe(Stream.decodeText(), Stream.mkString),
      stderr: ran.stderr.pipe(Stream.decodeText(), Stream.mkString),
    },
    { concurrency: "unbounded" },
  );
});

/** A line of a stack trace. */
const TRACE_LINE = /^ +at /m;

layer(NodeServices.layer)((it) => {
  describe.each([
    { args: ["pkg", "check"] },
    { args: ["pkg", "check", "--json"] },
    { args: ["--help"] },
  ])("rk $args from a deleted folder", ({ args }) => {
    it.effect("exits 1 saying so on stderr alone, with no trace", () =>
      Effect.gen(function* () {
        const { root } = yield* install;
        const before = 'mkdir gone && cd gone && rmdir "$PWD"';
        const { stderr, ...ended } = yield* rk({ root, before, args });
        expect(ended).toEqual({ status: 1, stdout: "" });
        expect(stderr).toContain("The folder this was run in no longer exists");
        expect(stderr).not.toMatch(TRACE_LINE);
      }),
    );
  });

  it.effect.each([{ extra: [] }, { extra: ["--json"] }])(
    "rk pkg check with $extra, its own package.json unreadable, exits 1 naming it on stderr alone",
    ({ extra }) =>
      Effect.gen(function* () {
        const { root, manifest } = yield* install;
        const before = `chmod 000 "${manifest}"`;
        const ended = yield* rk({ root, before, args: ["pkg", "check", ...extra] });
        expect(ended).toEqual({
          status: 1,
          stdout: "",
          stderr:
            "\nERROR\n  rk can't find the files it ships: Cannot read package config node_modules/@camocado/repokit/package.json: permission denied.\n",
        });
      }),
  );
});
