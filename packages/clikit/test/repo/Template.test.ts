import * as NodeServices from "@effect/platform-node/NodeServices";
import { expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Template from "@camocado/clikit/repo/Template";

layer(NodeServices.layer)("Template", (it) => {
  it.effect("reads each file but those in a skipped folder, a folder's own files first", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const dir = yield* fs.makeTempDirectoryScoped({ prefix: "clikit-template-" });
      const files = {
        "node_modules/x/index.js": "skipped",
        "src/dist/index.js": "skipped",
        "src/index.ts": "source",
        "src/internal/a.ts": "internal",
        "test/index.ts": "",
        "tsconfig.json": "{}",
      };
      for (const [file, text] of Object.entries(files)) {
        yield* fs.makeDirectory(path.dirname(path.join(dir, file)), { recursive: true });
        yield* fs.writeFileString(path.join(dir, file), text);
      }
      const read = yield* Template.read({ dir, skip: ["node_modules", "dist"] });
      expect([...read]).toEqual([
        ["tsconfig.json", "{}"],
        ["src/index.ts", "source"],
        ["src/internal/a.ts", "internal"],
        ["test/index.ts", ""],
      ]);
    }),
  );
});
