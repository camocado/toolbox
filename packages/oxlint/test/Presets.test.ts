import { expect, it } from "@effect/vitest";
import * as Presets from "@camocado/oxlint/Presets";

it("allOff turns off every rule the presets set, whatever each sets it to", () => {
  const style = { rules: { "effect/prefer-pipe": "warn", "effect/no-gen": ["error", {}] } };
  const correctness = { rules: { "effect/floating-effect": "error" } };
  expect(Presets.allOff([style, correctness, {}])).toEqual({
    "effect/prefer-pipe": "off",
    "effect/no-gen": "off",
    "effect/floating-effect": "off",
  });
});
