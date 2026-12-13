import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import * as Draft from "@camocado/clikit/Draft";
import { TestDraft } from "@camocado/clikit/testing";
import * as TsConfig from "@camocado/clikit-repo/TsConfig";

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
  }).pipe(Effect.provide(TestDraft.layer({ files: { [FILE]: text } })));

describe("TsConfig", () => {
  it.effect("reads a config with comments", () =>
    Effect.gen(function* () {
      const read = yield* TsConfig.read(FILE).pipe(
        Effect.provide(TestDraft.layer({ files: { [FILE]: config } })),
      );
      expect(read).toEqual({
        extends: "./base.json",
        compilerOptions: { strict: true },
        references: [],
      });
    }),
  );

  it.effect("sets what it extends, its references and an option, and keeps comments", () =>
    Effect.gen(function* () {
      const text = yield* edited(
        Effect.gen(function* () {
          yield* TsConfig.setExtends(FILE, ["./a.json", "./b.json"]);
          yield* TsConfig.setReferences(FILE, ["../core/tsconfig.build.json"]);
          yield* TsConfig.setCompilerOptions(FILE, { noEmit: true });
        }),
      );
      expect(text).toBe(`{
  // Emits the package.
  "extends": [
    "./a.json",
    "./b.json"
  ],
  "compilerOptions": {
    "strict": true, // always
    "noEmit": true
  },
  "references": [
    { "path": "../core/tsconfig.build.json" }
  ]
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
        Effect.provide(TestDraft.layer({ files: { [FILE]: text } })),
      );
      expect(error).toMatchObject({ _tag: "InvalidTsConfig", path: FILE });
    }),
  );
});
