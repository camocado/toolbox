import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";

/**
 * The stub a CLI's bin runs, as repokit's build template has it, run by Node
 * in a package with no build beside it, as after a fresh clone.
 */

layer(NodeServices.layer)((it) => {
  it.effect("with no build, exits 1 naming the package and vpr build", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "repokit-stub-" });
      const stub = path.join(dir, "bin", "bin.mjs");
      yield* fs.makeDirectory(path.dirname(stub));
      yield* fs.writeFileString(path.join(dir, "package.json"), '{ "name": "@acme/tool" }');
      yield* fs.copyFile(path.resolve(import.meta.dirname, "../templates/build/bin.mjs"), stub);
      const ran = yield* ChildProcess.make(process.execPath, [stub, "--help"]);
      const ended = yield* Effect.all(
        {
          status: ran.exitCode,
          stdout: ran.stdout.pipe(Stream.decodeText(), Stream.mkString),
          stderr: ran.stderr.pipe(Stream.decodeText(), Stream.mkString),
        },
        { concurrency: "unbounded" },
      );
      expect(ended).toEqual({
        status: 1,
        stdout: "",
        stderr: "ERROR\n  @acme/tool isn't built: run vpr build\n",
      });
    }),
  );
});
