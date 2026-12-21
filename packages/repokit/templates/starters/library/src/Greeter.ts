/**
 * An example service, laid out the way Effect's own packages write one: the
 * `Service` interface, a `Greeter` tag named after the module, a `layer`, and
 * typed errors.
 *
 * `index.ts` re-exports the module as a namespace, so callers write
 * `Greeter.Greeter` and `Greeter.layer`. Replace it with something real.
 *
 * @since 1.0.0
 */
import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import { format } from "./internal/format.ts";

const TypeId = "~@starter/library/Greeter";

/**
 * There was nobody to greet.
 *
 * @category errors
 * @since 1.0.0
 */
export class EmptyName extends Schema.TaggedError<EmptyName>(`${TypeId}/EmptyName`)("EmptyName", {
  /** The name as it was given. */
  input: Schema.String,
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `Cannot greet ${JSON.stringify(this.input)}: the name is empty`;
  }
}

/**
 * The shape of the `Greeter` service.
 *
 * @category models
 * @since 1.0.0
 */
export interface Service {
  /** Greets `name`, trimmed, failing with `EmptyName` when nothing is left. */
  readonly greet: (name: string) => Effect.Effect<string, EmptyName>;
}

/**
 * Greets people by name.
 *
 * **Example** (Greeting someone)
 *
 * ```ts
 * import * as Effect from "effect/Effect"
 * import * as Greeter from "@starter/library/Greeter"
 *
 * const program = Effect.gen(function* () {
 *   const greeter = yield* Greeter.Greeter
 *   return yield* greeter.greet("Ada")
 * }).pipe(Effect.provide(Greeter.layer))
 * // succeeds with "Hello, Ada!"
 * ```
 *
 * @category services
 * @since 1.0.0
 */
export class Greeter extends Context.Service<Greeter, Service>()("@starter/library/Greeter") {}

const greet = Effect.fn("Greeter.greet")(function* (name: string) {
  const trimmed = name.trim();
  if (trimmed === "") {
    return yield* EmptyName.make({ input: name });
  }
  return format(trimmed);
});

/**
 * The `Greeter` service.
 *
 * **Details**
 *
 * It needs nothing, so it is already built. Once the service depends on others,
 * switch to `Layer.effect(Service, Effect.gen(...))` and yield them there.
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = Layer.succeed(Greeter, Greeter.of({ greet }));
