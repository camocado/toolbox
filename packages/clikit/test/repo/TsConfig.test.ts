import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Draft from "@camocado/clikit/Draft";
import * as TsConfig from "@camocado/clikit/repo/TsConfig";
import * as InMemory from "../utils/inMemory.ts";

const FILE = "/repo/tsconfig.json";
const config = `{
  // Emits the package.
  "extends": "./base.json",
  "compilerOptions": {
    "strict": true // always
  },
  "references": []
}
`;

const edited = <E>(edit: Effect.Effect<void, E, Draft.Draft>, text = config) =>
  Effect.gen(function* () {
    yield* edit;
    return yield* (yield* Draft.Draft).readFileString(FILE);
  }).pipe(InMemory.withFiles({ [FILE]: text }));

describe("TsConfig", () => {
  it.effect("reads a config with comments", () =>
    Effect.gen(function* () {
      const read = yield* TsConfig.read(FILE).pipe(InMemory.withFiles({ [FILE]: config }));
      expect(read).toEqual({
        extends: "./base.json",
        compilerOptions: { strict: true },
        references: [],
      });
    }),
  );

  it.effect("sets its references, and keeps comments", () =>
    Effect.gen(function* () {
      const text = yield* edited(TsConfig.setReferences(FILE, ["../core/tsconfig.build.json"]));
      expect(text).toBe(`{
  // Emits the package.
  "extends": "./base.json",
  "compilerOptions": {
    "strict": true // always
  },
  "references": [
    { "path": "../core/tsconfig.build.json" }
  ]
}
`);
    }),
  );

  it.effect("sets an option, and keeps comments", () =>
    Effect.gen(function* () {
      const text = yield* edited(
        TsConfig.edit(FILE, (json) => ({
          ...json,
          compilerOptions: { strict: true, noEmit: true },
        })),
      );
      expect(text).toBe(`{
  // Emits the package.
  "extends": "./base.json",
  "compilerOptions": {
    "strict": true, // always
    "noEmit": true
  },
  "references": []
}
`);
    }),
  );

  it.effect("keeps what else a reference says when its path stays", () =>
    Effect.gen(function* () {
      const text = '{ "references": [{ "path": "../a", "circular": true }] }\n';
      expect(yield* edited(TsConfig.setReferences(FILE, ["../a"]), text)).toBe(text);
    }),
  );

  it.effect.each(["[]", '{ "references": {} }'])("refuses %s, naming the file", (text) =>
    Effect.gen(function* () {
      const error = yield* TsConfig.read(FILE).pipe(
        Effect.flip,
        InMemory.withFiles({ [FILE]: text }),
      );
      expect(error).toMatchObject({ _tag: "InvalidTsConfig", path: FILE });
    }),
  );
});
