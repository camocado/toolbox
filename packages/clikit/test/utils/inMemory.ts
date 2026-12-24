import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import type * as Draft from "@camocado/clikit/Draft";
import * as TestDraft from "@camocado/clikit/testing/TestDraft";

/** Runs an Effect over an in-memory Draft of `files`, at POSIX paths, for a test whose files are its own. */
export const withFiles =
  (files: Readonly<Record<string, string>>) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, Exclude<R, Draft.Draft>> =>
    Effect.provide(effect, TestDraft.layer({ files }).pipe(Layer.provide(Path.layer)));
