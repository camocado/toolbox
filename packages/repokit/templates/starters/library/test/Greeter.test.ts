import { expect, layer } from "@effect/vitest";
import * as Greeter from "@starter/library/Greeter";
import * as Effect from "effect/Effect";
import sample from "./fixtures/sample.json" with { type: "json" };

/** Every test in the block gets the service from one shared layer. */
layer(Greeter.layer)("Greeter", (it) => {
  it.effect("greets a name read from a fixture", () =>
    Effect.gen(function* () {
      const greeter = yield* Greeter.Greeter;
      expect(yield* greeter.greet(sample.name)).toBe("Hello, Ada!");
    }),
  );

  it.effect("fails with a typed error when there is nobody to greet", () =>
    Effect.gen(function* () {
      const greeter = yield* Greeter.Greeter;
      // flip swaps the channels, so the expected failure is the value under test.
      const error = yield* Effect.flip(greeter.greet("   "));
      expect(error).toMatchObject({ _tag: "EmptyName", input: "   " });
    }),
  );
});
