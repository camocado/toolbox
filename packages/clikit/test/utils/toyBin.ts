import * as NodeRuntime from "@effect/platform-node/NodeRuntime";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as Config from "effect/Config";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as CliError from "effect/cli/CliError";
import * as Command from "effect/cli/Command";
import * as CliKit from "@camocado/clikit/CliKit";

/**
 * A toy CLI's entry point, for a test to run as a process of its own: each
 * command ends one way. Its root marker, when it has one, is in `TOY_ROOT_MARKER`.
 */

/** An error meant for people: Effect prints its `userMessage`. */
class Refused extends Schema.TaggedError<Refused>()("Refused", {}) {
  override get message() {
    return "the toy won't budge";
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** An error nobody named for people: it has no `userMessage`. */
class Unnamed extends Schema.TaggedError<Unnamed>()("Unnamed", {
  message: Schema.String,
}) {}

/** A defect that can't be printed: the logger calls its `toJSON`, which throws. */
const unprintable = {
  toJSON: () => {
    throw new Error("no JSON");
  },
};

const toy = Command.make("toy").pipe(
  Command.withSubcommands([
    Command.make("die", {}, () => Effect.die(new Error("the toy broke"))),
    Command.make("fail", {}, () => Effect.fail(Unnamed.make({ message: "the toy broke" }))),
    Command.make("die-unprintable", {}, () => Effect.die(unprintable)),
    Command.make("refuse", {}, () => Effect.fail(Refused.make({}))),
    Command.make("interrupt", {}, () => Effect.interrupt),
  ]),
  CliKit.withRunMode,
);

const kit = Config.String("TOY_ROOT_MARKER").pipe(
  Config.option,
  Effect.map(
    Option.match({
      onNone: () => CliKit.layer(),
      onSome: (rootMarker) => CliKit.layer({ rootMarker }),
    }),
  ),
  Layer.unwrap,
);

Command.run(toy, { version: "1.2.3" }).pipe(
  Effect.provide(kit.pipe(Layer.provideMerge(NodeServices.layer))),
  NodeRuntime.runMain(CliKit.runMainOptions),
);
