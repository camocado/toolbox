import { Effect } from "effect";
import type * as Draft from "@camocado/clikit/Draft";
import * as TestDraft from "@camocado/clikit/testing/TestDraft";

/** Runs an Effect over an in-memory Draft of `files`, for a test whose files are its own. */
export const withFiles =
  (files: Readonly<Record<string, string>>) =>
  <A, E, R>(effect: Effect.Effect<A, E, R>): Effect.Effect<A, E, Exclude<R, Draft.Draft>> =>
    // oxlint-disable-next-line effecttsgo/strict-effect-provide -- the files are one test's own, and nothing outlives the Effect
    Effect.provide(effect, TestDraft.layer({ files }));
