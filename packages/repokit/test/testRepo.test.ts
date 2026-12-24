import { describe, expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Draft from "@camocado/clikit/Draft";
import * as Members from "#src/repo/Members";
import * as TestRepo from "./utils/testRepo.ts";

/** A Repo of one private package, in `packages/<folder>`. */
const repoOf = (folder: string) =>
  TestRepo.layer({ files: { ...TestRepo.EMPTY, ...TestRepo.privatePackage(folder) } });

const HELD = `${TestRepo.ROOT}/held.md`;

/** Holds `text` in the Draft of the Repo around it, and gives what that Repo then shows. */
const holding = Effect.fnUntraced(function* (text: string) {
  const draft = yield* Draft.Draft;
  yield* draft.writeFileString(HELD, text);
  return yield* shown;
});

/** The packages the Repo has, those on its disk, and what its Draft holds. */
const shown = Effect.gen(function* () {
  const { all } = yield* Members.Members;
  const draft = yield* Draft.Draft;
  const fs = yield* FileSystem.FileSystem;
  return {
    packages: (yield* all).flatMap(({ manifest: { name = "" }, kind }) =>
      kind === "package" ? [name] : [],
    ),
    folders: yield* fs.readDirectory(`${TestRepo.ROOT}/packages`),
    held: yield* draft.readFileString(HELD),
  };
});

const OUTER = { packages: ["@repo/outer"], folders: ["outer"], held: "outer" };
const INNER = { packages: ["@repo/inner"], folders: ["inner"], held: "inner" };

layer(Path.layer)((it) => {
  describe("a Repo in memory inside a block that has another", () => {
    it.layer(repoOf("outer"), { buildPerTest: true })((it) => {
      it.effect("sees only its own files and held changes, as the block's does", () =>
        Effect.gen(function* () {
          expect(yield* holding("outer")).toEqual(OUTER);
          expect(yield* holding("inner").pipe(Effect.provide(repoOf("inner")))).toEqual(INNER);
          expect(yield* shown).toEqual(OUTER);
        }),
      );

      it.effect("sees only its own when a test builds its layer", () =>
        Effect.gen(function* () {
          yield* holding("outer");
          const inner = yield* Layer.build(repoOf("inner"));
          expect(yield* Effect.provideContext(holding("inner"), inner)).toEqual(INNER);
          expect(yield* shown).toEqual(OUTER);
        }),
      );

      it.layer(repoOf("inner"), { buildPerTest: true })((it) => {
        it.effect("sees only its own in a block of its own", () =>
          Effect.gen(function* () {
            expect(yield* holding("inner")).toEqual(INNER);
          }),
        );
      });
    });
  });
});
