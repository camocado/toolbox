import { describe, expect, it } from "@effect/vitest";
import { Effect } from "effect";
import * as Model from "#src/internal/repo/model";

describe("Model.decodeScope", () => {
  it.effect("trims a scope given with its @", () =>
    Effect.gen(function* () {
      expect(yield* Model.decodeScope(" @acme-labs ")).toBe("@acme-labs");
    }),
  );
});

describe("Model.decodeNewPackageName", () => {
  it.effect("trims a scoped name, then splits it into its scope and its folder's name", () =>
    Effect.gen(function* () {
      expect(yield* Model.decodeNewPackageName(" @acme/widget ")).toEqual({
        scope: "@acme",
        name: "widget",
      });
    }),
  );

  it.effect("names a scope with nothing after its @ as the scope", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(Model.decodeNewPackageName("@/widget"));
      expect(error).toMatchObject({ _tag: "InvalidScope", input: "@" });
    }),
  );

  it.effect(
    "rejects a bad or missing name after a good scope, or a slash without one, as the name",
    () =>
      Effect.gen(function* () {
        for (const input of ["@acme/My_Widget", "@acme/", "@acme", "acme/widget", "My_Widget"]) {
          const error = yield* Effect.flip(Model.decodeNewPackageName(input));
          expect(error).toMatchObject({ _tag: "InvalidName", input });
        }
      }),
  );
});

describe("Model.decodePackageRef", () => {
  it.effect("trims a package.json name", () =>
    Effect.gen(function* () {
      expect(yield* Model.decodePackageRef(" @acme/widget ")).toBe("@acme/widget");
    }),
  );

  it.effect("rejects a name with nothing left once trimmed", () =>
    Effect.gen(function* () {
      const error = yield* Effect.flip(Model.decodePackageRef("   "));
      expect(error).toMatchObject({ _tag: "InvalidName", input: "   " });
    }),
  );
});
