import * as Draft from "@camocado/clikit/Draft";
import * as DryRun from "@camocado/clikit/DryRun";
import * as Json from "@camocado/clikit/Json";
import * as TestDraft from "@camocado/clikit/testing/TestDraft";
import { describe, expect, it } from "@effect/vitest";
import { Effect, type Schema } from "effect";

/**
 * JSON editing on its own, over CliKit's in-memory Draft: the text an edit
 * leaves in the file, and when it holds nothing.
 */

const MANIFEST = "/repo/package.json";

const manifest = [
  "{",
  '  "name": "widget",',
  '  "version": "1.0.0",',
  '  "scripts": {',
  '    "build": "tsrs",',
  '    "test": "vp test"',
  "  },",
  '  "private": true',
  "}",
  "",
].join("\n");

/** Edits `text`, held at `MANIFEST`, with `f`; the file's text afterwards. */
const edited = (text: string, f: (json: Schema.Json) => Schema.Json) =>
  Effect.gen(function* () {
    yield* Json.edit(MANIFEST, f);
    return yield* Effect.flatMap(Draft.Draft, (draft) => draft.readFileString(MANIFEST));
  }).pipe(Effect.provide(TestDraft.layer({ files: { [MANIFEST]: text } })));

const isObject = (json: Schema.Json): json is Schema.JsonObject =>
  typeof json === "object" && json !== null && !Array.isArray(json);

/** Sets `key` on an object, leaving any other value alone. */
const set = (key: string, value: Schema.Json) => (json: Schema.Json) =>
  isObject(json) ? { ...json, [key]: value } : json;

describe("a JSON edit", () => {
  it.effect("keeps every untouched key where it was, and adds a new one last", () =>
    Effect.gen(function* () {
      const text = yield* edited(manifest, (json) =>
        isObject(json) ? { ...json, version: "1.1.0", type: "module" } : json,
      );
      expect(text).toBe(
        [
          "{",
          '  "name": "widget",',
          '  "version": "1.1.0",',
          '  "scripts": {',
          '    "build": "tsrs",',
          '    "test": "vp test"',
          "  },",
          '  "private": true,',
          '  "type": "module"',
          "}",
          "",
        ].join("\n"),
      );
    }),
  );

  it.effect("keeps the keys around one it removes where they were", () =>
    Effect.gen(function* () {
      const text = yield* edited(manifest, (json) => {
        if (!isObject(json)) return json;
        const { version: _, ...rest } = json;
        return rest;
      });
      expect(JSON.parse(text)).toEqual({
        name: "widget",
        scripts: { build: "tsrs", test: "vp test" },
        private: true,
      });
      expect(Object.keys(JSON.parse(text))).toEqual(["name", "scripts", "private"]);
    }),
  );

  it.effect("keeps the file's indent, and its lack of a final newline", () =>
    Effect.gen(function* () {
      const tabs = '{\n\t"name": "widget",\n\t"nested": {\n\t\t"a": 1\n\t}\n}';
      expect(yield* edited(tabs, set("name", "gadget"))).toBe(
        '{\n\t"name": "gadget",\n\t"nested": {\n\t\t"a": 1\n\t}\n}',
      );
      const four = '{\n    "name": "widget"\n}\n';
      expect(yield* edited(four, set("name", "gadget"))).toBe('{\n    "name": "gadget"\n}\n');
    }),
  );

  it.effect("keeps Windows line endings", () =>
    Effect.gen(function* () {
      const crlf = '{\r\n  "name": "widget",\r\n  "private": true\r\n}\r\n';
      expect(yield* edited(crlf, set("name", "gadget"))).toBe(
        '{\r\n  "name": "gadget",\r\n  "private": true\r\n}\r\n',
      );
    }),
  );

  it.effect("keeps a file on one line on one line, and indents an empty one", () =>
    Effect.gen(function* () {
      expect(yield* edited('{"name":"widget"}', set("private", true))).toBe(
        '{"name":"widget","private":true}',
      );
      expect(yield* edited("{}\n", set("name", "widget"))).toBe('{\n  "name": "widget"\n}\n');
    }),
  );

  it.effect("that leaves the value as it was holds nothing, whatever the layout", () =>
    Effect.gen(function* () {
      const compact = '{\n  "files": ["src", "dist"]\n}\n';
      const committed = yield* Effect.gen(function* () {
        yield* Json.edit(MANIFEST, (json) => json);
        return yield* Effect.flatMap(Draft.Draft, (draft) => draft.commit);
      }).pipe(
        Effect.provideService(DryRun.DryRun, true),
        Effect.provide(TestDraft.layer({ files: { [MANIFEST]: compact } })),
      );
      expect(committed.changes).toEqual([]);
    }),
  );

  it.effect("keeps comments, and the formatting of every value it doesn't change", () =>
    Effect.gen(function* () {
      const config = [
        "// Emits the package.",
        "{",
        '  "extends": "./base.json", // shared rules',
        '  "include": ["src", "test"],',
        "  /* what the build adds */",
        '  "compilerOptions": {',
        "    // No ambient types.",
        '    "types": [],',
        '    "noEmit": true // nothing is written',
        "  }",
        "}",
        "",
      ].join("\n");
      const text = yield* edited(config, (json) =>
        isObject(json) && isObject(json["compilerOptions"] ?? null)
          ? {
              ...json,
              extends: "./other.json",
              compilerOptions: { types: [], noEmit: false, strict: true },
            }
          : json,
      );
      expect(text).toBe(
        [
          "// Emits the package.",
          "{",
          '  "extends": "./other.json", // shared rules',
          '  "include": ["src", "test"],',
          "  /* what the build adds */",
          '  "compilerOptions": {',
          "    // No ambient types.",
          '    "types": [],',
          '    "noEmit": false, // nothing is written',
          '    "strict": true',
          "  }",
          "}",
          "",
        ].join("\n"),
      );
    }),
  );

  it.effect("keeps a comment marker inside a string as text", () =>
    Effect.gen(function* () {
      const text = '{\n  "url": "https://a.b/*c*/\\"//",\n  "a": 1\n}\n';
      expect(yield* edited(text, set("a", 2))).toBe(text.replace('"a": 1', '"a": 2'));
    }),
  );

  it.effect("keeps number-like keys where they were (#104)", () =>
    Effect.gen(function* () {
      const text = '{\n  "b": 1,\n  "10": 2,\n  "a": 3\n}\n';
      expect(yield* edited(text, set("b", 5))).toBe(text.replace('"b": 1', '"b": 5'));
      expect(yield* edited(text, set("c", 4))).toBe(text.replace('"a": 3', '"a": 3,\n  "c": 4'));
    }),
  );

  const abc = '{\n  "a": 1, // one\n  "b": 2,\n  // three\n  "c": 3 // last\n}\n';

  it.effect.each([
    { key: "a", left: '{\n  "b": 2,\n  // three\n  "c": 3 // last\n}\n' },
    { key: "b", left: '{\n  "a": 1, // one\n  // three\n  "c": 3 // last\n}\n' },
    { key: "c", left: '{\n  "a": 1, // one\n  "b": 2\n  // three\n}\n' },
  ])("removes $key with the comment beside it, and no other", ({ key, left }) =>
    Effect.gen(function* () {
      const text = yield* edited(abc, (json) =>
        isObject(json)
          ? Object.fromEntries(Object.entries(json).filter(([name]) => name !== key))
          : json,
      );
      expect(text).toBe(left);
    }),
  );

  it.effect("adds a key where the function puts it, first, between or last", () =>
    Effect.gen(function* () {
      const text = yield* edited(abc, (json) =>
        isObject(json)
          ? { z: 0, a: json["a"] ?? 0, m: [1], b: json["b"] ?? 0, c: json["c"] ?? 0, n: {} }
          : json,
      );
      expect(text).toBe(
        [
          "{",
          '  "z": 0,',
          '  "a": 1, // one',
          '  "m": [',
          "    1",
          "  ],",
          '  "b": 2,',
          "  // three",
          '  "c": 3, // last',
          '  "n": {}',
          "}",
          "",
        ].join("\n"),
      );
    }),
  );

  it.effect("writes an object with one key on one line inside a list", () =>
    Effect.gen(function* () {
      const text = yield* edited('{\n  "references": []\n}\n', () => ({
        references: [{ path: "../a" }, { path: "../b", prepend: true }],
      }));
      expect(text).toBe(
        [
          "{",
          '  "references": [',
          '    { "path": "../a" },',
          "    {",
          '      "path": "../b",',
          '      "prepend": true',
          "    }",
          "  ]",
          "}",
          "",
        ].join("\n"),
      );
    }),
  );

  /** `text` without `key`. */
  const without = (text: string, key: string) =>
    edited(text, (json) =>
      isObject(json)
        ? Object.fromEntries(Object.entries(json).filter(([name]) => name !== key))
        : json,
    );

  it.effect.each([
    { text: '{ "a": 1,\n  "b": 2 }\n', key: "a", left: '{ \n  "b": 2 }\n' },
    {
      text: '{\n  "a": 1, // note\n  "b": 2 }\n',
      key: "b",
      left: '{\n  "a": 1 // note\n  }\n',
    },
    { text: '{ // note\n  "a": 1, "b": 2\n}\n', key: "a", left: '{ // note\n  "b": 2\n}\n' },
    { text: '{\n  // keep\n  "a": 1\n}\n', key: "a", left: "{\n  // keep\n}\n" },
  ])("removes $key however the file is laid out: $text", ({ text, key, left }) =>
    Effect.gen(function* () {
      expect(yield* without(text, key)).toBe(left);
    }),
  );

  it.effect("keeps the comment in an object it fills", () =>
    Effect.gen(function* () {
      expect(yield* edited("{\n  // keep\n}\n", set("a", 1))).toBe('{\n  // keep\n  "a": 1\n}\n');
    }),
  );

  it.effect("keeps a trailing comma, which a tsconfig may have, until a key follows it", () =>
    Effect.gen(function* () {
      const text = '{\n  "a": [1, 2,],\n  "b": 1, // last }\n}\n';
      expect(yield* edited(text, set("b", 2))).toBe(text.replace('"b": 1', '"b": 2'));
      expect(yield* edited(text, set("c", 3))).toBe(
        '{\n  "a": [1, 2,],\n  "b": 1, // last }\n  "c": 3\n}\n',
      );
    }),
  );

  it.effect("replaces the last key with another", () =>
    Effect.gen(function* () {
      const text = yield* edited('{\n  "a": 1,\n  "b": 2\n}\n', () => ({ a: 1, c: 3 }));
      expect(text).toBe('{\n  "a": 1,\n  "c": 3\n}\n');
    }),
  );

  it.effect("writes an object whose keys change order in the order asked for", () =>
    Effect.gen(function* () {
      const text = yield* edited('{\n  "deps": {\n    "b": 1,\n    "a": 2\n  }\n}\n', () => ({
        deps: { a: 2, b: 1 },
      }));
      expect(text).toBe('{\n  "deps": {\n    "a": 2,\n    "b": 1\n  }\n}\n');
    }),
  );

  it.effect("of a file that isn't JSON fails naming the file", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(edited("{ name: widget }", (json) => json));
      expect(error).toMatchObject({ _tag: "InvalidJson", path: MANIFEST });
      expect(error.message).toContain(`${MANIFEST} isn't valid JSON`);
    }),
  );
});
