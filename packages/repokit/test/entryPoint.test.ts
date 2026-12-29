import { fileURLToPath } from "node:url";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as ChildProcess from "effect/process/ChildProcess";
import { runProcess } from "./utils/runProcess.ts";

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

/** Runs `before` in the shell at `root`, then `rk pkg check` from the folder it leaves the shell in. */
const pkgCheck = Effect.fnUntraced(function* (options: {
  readonly root: string;
  readonly before: string;
  readonly extra: ReadonlyArray<string>;
}) {
  const { root, before, extra } = options;
  const path = yield* Path.Path;
  const bin = path.join(root, "node_modules/@camocado/repokit/bin/bin.mjs");
  const command = [process.execPath, bin, "pkg", "check", ...extra];
  return yield* runProcess(
    ChildProcess.make("sh", ["-c", `${before} && exec "$@"`, "sh", ...command], {
      cwd: root,
      // The task runner sets FORCE_COLOR for `vpr test`, and rk would print colour.
      env: { FORCE_COLOR: undefined },
      extendEnv: true,
    }),
  );
});

/** A line of a stack trace. */
const TRACE_LINE = /^ +at /m;

layer(NodeServices.layer)((it) => {
  // CliKit's own `entryPoint.test.ts` has the other ways to run a CLI there.
  it.effect("from a deleted folder, exits 1 saying so on stderr alone, with no trace", () =>
    Effect.gen(function* () {
      const { root } = yield* install;
      const before = 'mkdir gone && cd gone && rmdir "$PWD"';
      const { stderr, ...ran } = yield* pkgCheck({ root, before, extra: ["--json"] });
      expect(ran).toEqual({ status: 1, stdout: "" });
      expect(stderr).toContain("no longer exists");
      expect(stderr).not.toMatch(TRACE_LINE);
    }),
  );

  it.effect.each([{ extra: [] }, { extra: ["--json"] }])(
    "with $extra, its own package.json unreadable, exits 1 naming it on stderr alone, with no trace",
    ({ extra }) =>
      Effect.gen(function* () {
        const { root, manifest } = yield* install;
        const before = `chmod 000 "${manifest}"`;
        const { stderr, ...ran } = yield* pkgCheck({ root, before, extra });
        expect(ran).toEqual({ status: 1, stdout: "" });
        // The rest of the message is Node's.
        expect(stderr).toMatch(
          /^\nERROR\n  rk can't find the files it ships: .*node_modules\/@camocado\/repokit\/package\.json/,
        );
        expect(stderr).not.toMatch(TRACE_LINE);
      }),
  );
});
