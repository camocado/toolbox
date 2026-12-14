import { NodeServices } from "@effect/platform-node";
import { expect, layer } from "@effect/vitest";
import { Effect, FileSystem, Layer, Path } from "effect";
import * as Draft from "@camocado/clikit/Draft";
import * as Model from "#src/internal/repo/model";
import * as Repo from "#src/internal/repo/repo";
import * as Settings from "#src/internal/repo/settings";
import { SETTINGS } from "./settings.ts";
import * as TestToolchain from "./TestToolchain.ts";

/**
 * The templates repokit ships, as `pkg add` copies them into this Repo. The
 * copies are only held in the Draft, never committed.
 */

const thisRepo = Layer.unwrap(
  Effect.map(Path.Path, (path) => {
    const root = path.resolve(import.meta.dirname, "../../..");
    const templatesDir = path.resolve(import.meta.dirname, "../templates");
    return Repo.layerAt({ root, templatesDir }).pipe(Layer.provide(TestToolchain.layer({ root })));
  }),
).pipe(
  Layer.merge(Draft.layerFileSystem),
  Layer.merge(Layer.succeed(Settings.Current, SETTINGS)),
  Layer.provideMerge(NodeServices.layer),
);

const extendsOf = (tsconfig: string) => /"extends"\s*:\s*"([^"]+)"/.exec(tsconfig)?.[1] ?? "";

layer(thisRepo)("repokit's templates", (it) => {
  it.effect("each extend the root base, in place and once copied", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const draft = yield* Draft.Draft;
      const repo = yield* Repo.Repo;
      const base = path.join(repo.root, "tsconfig.base.json");
      const templates = yield* repo.templates;
      expect(templates).toContain("pkg-effect");
      for (const templateName of templates) {
        const template = yield* repo.template(templateName);
        const inPlace = yield* fs.readFileString(path.join(template.dir, "tsconfig.json"));
        expect(path.resolve(template.dir, extendsOf(inPlace))).toBe(base);

        const { packagePath } = yield* repo.planCreate({
          template,
          folder: "packages",
          name: yield* Model.decodeNewPackageName(`copy-of-${templateName}`),
          visibility: "private",
          install: false,
        });
        const copied = yield* draft.readFileString(path.join(packagePath, "tsconfig.json"));
        expect(extendsOf(copied)).toBe("../../tsconfig.base.json");
      }
    }),
  );
});
