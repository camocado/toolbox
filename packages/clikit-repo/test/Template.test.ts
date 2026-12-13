import { NodeServices } from "@effect/platform-node";
import { expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Path } from "effect";
import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Template from "@camocado/clikit-repo/Template";

layer(NodeServices.layer)("Template", (it) => {
  it.effect("copies what it doesn't skip, with each file's text as the CLI changes it", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "clikit-repo-template-" });
      const dir = path.join(root, "template");
      const image = new Uint8Array([0xff, 0xfe, 0x00, 0x80]);
      for (const inside of ["src", "test", "node_modules/x", "src/dist"]) {
        yield* fs.makeDirectory(path.join(dir, inside), { recursive: true });
      }
      yield* fs.writeFileString(path.join(dir, "package.json"), '{ "name": "NAME" }');
      yield* fs.writeFileString(path.join(dir, "src/index.ts"), 'export const name = "NAME";\n');
      yield* fs.writeFileString(path.join(dir, "node_modules/x/index.js"), "NAME");
      yield* fs.writeFileString(path.join(dir, "src/dist/index.js"), "NAME");
      yield* fs.writeFile(path.join(dir, "logo.png"), image);
      yield* fs.writeFileString(path.join(dir, "test/index.ts"), "");

      const to = path.join(root, "packages/widget");
      const seen: Array<string> = [];
      yield* Effect.gen(function* () {
        const template = yield* Template.read({ dir, skip: ["node_modules", "dist"] });
        yield* Template.copy({
          template,
          to,
          transform: (file) => {
            seen.push(file.path);
            return file.text.replaceAll("NAME", "widget");
          },
        });
        expect(yield* fs.exists(to)).toBe(false);
        yield* (yield* Draft.Draft).commit;
      }).pipe(Effect.provideService(DryRun.DryRun, false), Effect.provide(Draft.layerFileSystem));

      expect(seen).toEqual(["logo.png", "package.json", "src/index.ts", "test/index.ts"]);
      expect((yield* fs.readDirectory(to, { recursive: true })).sort()).toEqual([
        "logo.png",
        "package.json",
        "src",
        "src/index.ts",
        "test",
        "test/index.ts",
      ]);
      expect(yield* fs.readFileString(path.join(to, "package.json"))).toBe('{ "name": "widget" }');
      expect([...(yield* fs.readFile(path.join(to, "logo.png")))]).toEqual([...image]);
    }),
  );

  it.effect("leaves what is already there alone, what it skips included", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "clikit-repo-template-" });
      const put = Effect.fnUntraced(function* (file: string, text: string) {
        yield* fs.makeDirectory(path.dirname(path.join(root, file)), { recursive: true });
        yield* fs.writeFileString(path.join(root, file), text);
      });
      yield* put("template/src/a.ts", "new");
      yield* put("template/node_modules/x.js", "theirs");
      yield* put("to/node_modules/keep.js", "mine");
      yield* put("to/src/b.ts", "mine");
      yield* Effect.gen(function* () {
        const template = yield* Template.read({
          dir: path.join(root, "template"),
          skip: ["node_modules"],
        });
        yield* Template.copy({ template, to: path.join(root, "to") });
        yield* (yield* Draft.Draft).commit;
      }).pipe(Effect.provideService(DryRun.DryRun, false), Effect.provide(Draft.layerFileSystem));
      const files = yield* fs.readDirectory(path.join(root, "to"), { recursive: true });
      expect(files.filter((file) => path.extname(file) !== "").sort()).toEqual([
        "node_modules/keep.js",
        "src/a.ts",
        "src/b.ts",
      ]);
    }),
  );
});
