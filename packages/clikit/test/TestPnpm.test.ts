import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as TestPnpm from "@camocado/clikit/testing/TestPnpm";

/** A folder whose `package.json` holds `manifest`. */
const rootWith = Effect.fnUntraced(function* (manifest: object) {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "clikit-pnpm-" });
  yield* fs.writeFileString(`${root}/package.json`, JSON.stringify(manifest));
  return root;
});

layer(NodeServices.layer)("TestPnpm.devEngines", (it) => {
  it.effect("is the Repo's pnpm, which pnpm is told not to look up", () =>
    Effect.gen(function* () {
      const packageManager = { name: "pnpm", version: "12.1.0", onFail: "download" };
      const root = yield* rootWith({ name: "mine", devEngines: { packageManager } });
      expect(yield* TestPnpm.devEngines(root)).toEqual({
        packageManager: { name: "pnpm", version: "12.1.0", onFail: "ignore" },
      });
    }),
  );

  it.effect.each([
    { says: "no devEngines", manifest: {} },
    { says: "no version", manifest: { devEngines: { packageManager: { name: "pnpm" } } } },
    {
      says: "another package manager",
      manifest: { devEngines: { packageManager: { name: "yarn", version: "4.0.0" } } },
    },
  ])("fails for a Repo with $says", ({ manifest }) =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(TestPnpm.devEngines(yield* rootWith(manifest)));
      expect(error._tag).toBe("SchemaError");
    }),
  );
});
