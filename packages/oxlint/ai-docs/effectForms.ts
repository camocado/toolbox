/**
 * The forms `tagged-errors`, `effect-ids` and `type-id-identity` hold Effect
 * code to, as `src/Widget.ts`, a public module of the Library `@acme/widget`,
 * writes them. In an internal module, `<Module>` is the public module it
 * serves, never its own path under `internal/`.
 */
import * as Context from "effect/Context";
import type * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

// effect-ids: "~<package>/<Module>", with "/<Name>" after it for a second ID in one module.
const TypeId = "~@acme/widget/Widget";

/**
 * tagged-errors: the identifier is `${TypeId}/<Tag>`, and the error carries
 * its module's type ID. type-id-identity: the property under the type ID holds
 * the type ID itself, never data.
 */
export class WidgetNotFound extends Schema.TaggedError<WidgetNotFound>(`${TypeId}/WidgetNotFound`)(
  "WidgetNotFound",
  { id: Schema.String },
) {
  readonly [TypeId] = TypeId;
}

/** effect-ids: a context key is "<package>/<Module>", with no `~`. */
export class Widgets extends Context.Service<
  Widgets,
  { readonly find: (id: string) => Effect.Effect<string, WidgetNotFound> }
>()("@acme/widget/Widget") {}
