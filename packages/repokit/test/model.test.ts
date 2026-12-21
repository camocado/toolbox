/* oxlint-disable camocado/no-internal-imports -- The new package name decoder's refusals, over a table of inputs. */
import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Model from "#src/internal/repo/model";

describe("Model.decodeNewPackageName", () => {
  it.effect.each([
    // A scope npm would not accept is named as the scope, as given.
    { input: "@/widget", refused: { _tag: "InvalidScope", input: "@" } },
    // A bad or missing name after a good scope, or a slash without one, is the name.
    { input: "@acme/My_Widget", refused: { _tag: "InvalidName", input: "@acme/My_Widget" } },
    { input: "@acme/", refused: { _tag: "InvalidName", input: "@acme/" } },
    { input: "@acme", refused: { _tag: "InvalidName", input: "@acme" } },
    { input: "acme/widget", refused: { _tag: "InvalidName", input: "acme/widget" } },
    { input: "My_Widget", refused: { _tag: "InvalidName", input: "My_Widget" } },
  ])("refuses $input as $refused._tag", ({ input, refused }) =>
    Effect.gen(function* () {
      expect(yield* Effect.flip(Model.decodeNewPackageName(input))).toMatchObject(refused);
    }),
  );
});
