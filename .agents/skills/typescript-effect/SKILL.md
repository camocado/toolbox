---
name: typescript-effect
description: Opinionated guide for building production TypeScript applications with Effect v4.
user-invocable: false
license: MIT
compatibility: Requires Effect v4. Examples are reviewed against the version documented in this repository.
disable-model-invocation: true
---

# Effect

Write against the Effect v4 version installed in this workspace, using the production defaults in this skill. Established project conventions still take precedence unless the task is explicitly changing them.

## Source Rule

The installed `effect` package is the source of truth when:

- What you remember disagrees with this skill (notify the operator)
- This skill disagrees with the installed package (notify the operator)
- The topic is not covered by this skill

Read it from the package or app you are working in, at `<app|package>/node_modules/effect`. The `effect`
catalog in `pnpm-workspace.yaml` pins one version for the whole workspace, and the `@effect/*`
packages share that version. Inside the package:

- `AGENTS.md`: upstream's guidance for writing Effect code
- `ai-docs/src/`: worked examples grouped by area (streams, schedules, testing, HTTP, SQL, CLI, AI)
- `src/`: the module source, to confirm a signature or import path before you use it

`AGENTS.md` and `ai-docs/` show application code. Where they differ from `src/`, follow `src/`.
Library code follows `src/`'s own patterns for identity:

- **A type ID** is an unexported `"~<package>/<Module>[/<Name>]"` const, as in `src/Chunk.ts`. A
  type-ID property usually marks what a value is, holding `typeof TypeId` or a variance struct.
  `src/` also keeps a module's own data under one, out of the way of the named properties: a class's
  private state, as `SnapshotTypeId` in `src/ui/Query.ts`, or data added to a user's class, as in
  `src/schema/VariantSchema.ts`. In an exported type, whatever the property names is public too, so
  it never names an `@internal` type.
- **An error** passes its module's type ID as its identifier, `` `${TypeId}/<Tag>` ``, and carries
  it as `readonly [TypeId] = TypeId`, as in `src/cli/CliError.ts`. A module whose errors are
  exported as a union exports a guard that checks for the type ID, as `isCliError` does.
- **A context key** is `"<package>/<Module>[/<Name>]"`, named for the public module it serves,
  even when it is defined in `internal/`, as `"effect/Clock"` is.
- **`<Module>`** is the public module's path under `src/`, such as `cli/Prompt`. In an internal
  module, it is the public module the key serves.
- **No brand type argument** on an error or a data class, though the language service suggests
  `{ readonly brand: unique symbol }`. For an error the type ID does the brand's job with a
  property that exists at runtime: two errors with one tag and the same fields, from two modules,
  are told apart by their modules' type IDs. A data class has no such member, so a plain object
  passes for one: construct it with its `.make`, or decode it, never as a literal.

Check these before guessing:

- the nearest `AGENTS.md` and any project-local Effect practices doc
- the installed `effect` package, as above

## Effect's Own First

Before writing a fake, a helper or a formatter, search the installed `effect` for it, `effect/testing` included. It already has `TestTerminal`, `TestConsole`, `Stdio.layerTest` and `Formatter`.

Call a service through its module's functions: `yield* Console.log("a")`. Yield the service itself, `yield* Console.Console`, only to pass it on or replace it.

## Branch Chooser

Read only the branch references that match the task.

- Data models, schemas, brands, variants, optional keys, or decoders: read `references/SCHEMA.md`.
- Services, module surfaces, layers, runtime wiring, errors, `Effect.fn`, or test services: read `references/SERVICES_LAYERS.md`.
- Runtime config, env variables, `ConfigProvider`, or `layerConfig`: read `references/CONFIG.md`.
- Retry, repeat, polling, backoff, jitter, rate-limit-aware policies, or pass loops: read `references/SCHEDULING.md`.
- Memoization, per-key TTL caches, deduplicating concurrent lookups, or request batching: read `references/CACHING.md`.
- Streams, event sources, async iterables, queues/pubsubs, pagination, backpressure, or stream consumers: read `references/STREAMS.md`.
- Outgoing HTTP calls, Effect HttpClient, status handling, or HTTP rate limiting: read `references/HTTP_CLIENTS.md`.
- Effect tests, time, sleeps, concurrency synchronization, or fakes: read `references/TESTING.md`.
- Building or reviewing a CLI, its commands, flags, `--help`, errors, exit codes, or output (text or `--json`): read `references/CLI.md`.
- Effect lint rules, language-service plugin options, unstable-API allowlists, or a rule that won't fire: read `references/DIAGNOSTICS.md`.

If a task spans several branches, read all matching files before editing.

## Overriding typescript

This skill is read after [[typescript]], and its rules still hold in Effect code except where this section replaces them:

- **Branded types**: a constrained branded schema (`references/SCHEMA.md`), not a hand-written `__brand` intersection.
- **Discriminated unions**: `Data.TaggedEnum` for internal state and `Schema.TaggedUnion` for a union that crosses a system boundary, discriminated by `_tag` rather than `kind`.
- **Type guards and exhaustiveness**: the schema's guard (`Schema.is`, a tagged union's `.guards`) and exhaustive `$match` / `.match`, not a hand-written `isX` or `never` arm.
- **Schema-derived types**: `Schema.Schema.Type<typeof X>` behind a same-name `interface`.
- **`satisfies`**: for a value whose type has a schema, the schema's `.make(...)` (`references/SCHEMA.md`). `satisfies` stays for plain interfaces and configuration.
- **Decoding**: `Schema.decodeUnknownEffect(...)`, so a failed decode stays in the error channel.
- **Pure business logic** (from [[principle-boundary-discipline]]): business logic is Effect code in services, with its dependencies in the requirements channel. It stays pure because an effect is a description, not because it avoids Effect. Typed errors flow through the program and map to transport responses only at the edge (see Boundary Rules). The principle's two tests still apply: is this data crossing a boundary right now, and can this logic be a service the thin handler calls?

## Core Defaults

- Compose workflows with `Effect.gen(function* () { ... })`.
- Define public service methods and non-trivial internal service methods with `Effect.fn("Domain.operation")`.
- Use `Effect.fnUntraced` only for internal helpers where stack-frame/span metadata is intentionally unnecessary.
- Prefer `Context.Service` for application services when the codebase has not standardized on another current service-tag style.
- Name the tag class after its module and its shape `Service`, as Effect's own packages do: `class UserRepo extends Context.Service<UserRepo, Service>()(...)`, imported as `import * as UserRepo`.
- Import another package's modules by their own path, as namespaces, never from a barrel such as `effect` or `effect/cli`: `import * as Prompt from "effect/cli/Prompt"`. Wherever code runs unbundled (tests, an unbundled CLI, a consumer without a bundler), Node loads every module a barrel re-exports: one CLI started in 434 ms with barrel imports and 208 ms by path. The `effect` root's functions are called through its `Function` module: `Function.pipe(…)`. Effect's own examples import from barrels; this rule wins.
- When a module of yours exports a name an Effect import also has, such as an `Ask.Prompt` beside Effect's `Prompt`, import Effect's under an `Effect` prefix (`import * as EffectPrompt from "effect/cli/Prompt"`), so a reader sees which is Effect's primitive. Never another alias, such as `CliPrompt`.
- Build real service implementations as a `make` effect returning `UserRepo.of({ ... })`, provided by `Layer.effect(UserRepo, make)`.
- Model records with `Schema.Struct(...)` plus a same-name `interface`.
- Model typed Effect errors with `Schema.TaggedError`.
- Read runtime config through `Config`, not direct `process.env` access in application logic.
- Use `Schedule` for retry, repeat, polling, pacing, and backoff policies.
- Use `Stream` for effectful sources that emit many values over time and need pull, backpressure, interruption, or transformation.
- Prefer Effect HTTP client modules for outgoing HTTP in Effect applications when their typed errors, layers, and client transforms are useful.
- Prefer Effect-aware tests, explicit layers, and deterministic synchronization over sleeps.
- Decode unknown wire input with `Schema.decodeUnknownEffect(...)`; use `schema.makeEffect(...)` for typed constructor input with validation. Reserve throwing `schema.make(...)` for trusted construction, and never use casts to skip validation.

## Plain Data

Native array, string and object methods are the default, and Effect's own source uses them far more than `Array` and `Record`. Use Effect's version where it adds something:

- **Position or search**: `Array.findFirstIndex`, `Array.findLastIndex`, `String.indexOf`, `String.lastIndexOf` and `String.search` return an `Option`. The native ones return `-1`, which no type makes the caller handle.
- **First match**: `Array.findFirst` when the code goes on to use the `Option`; native `find` when `undefined` is handled on the spot.
- **Same keys, new values, or fewer entries**: `Record.map(self, f)` and `Record.filter(self, predicate)`, rather than rebuilding the record from `Object.entries`.
- **Keys of a record fixed in our own code**: `Record.keys`, which types them as that record's keys. For decoded data use `Object.keys`, as the value may hold others.
- **Reading JSON**: decode with `Schema.fromJsonString(schema)`, so bad input is a typed failure. `JSON.stringify` is fine for our own plain data.
- **Everything else** (`map`, `filter`, `join`, `split`): the native method.

## Quick Selection Guide

- Ordinary object record: `Schema.Struct(...)` plus same-name `interface`.
- Scalar ID/value object: constrained branded schema.
- Internal workflow decision or state: `Data.TaggedEnum<...>` plus `Data.taggedEnum<...>()` constructors and exhaustive `$match`.
- Reusable boundary-crossing tagged variant: `Schema.TaggedStruct(...)` plus same-name `interface`.
- Boundary-crossing tagged union: `Schema.TaggedUnion(...)` with `.cases`, `.guards`, and `.match`.
- External/custom discriminator such as `type`: `Schema.Struct({ type: Schema.tag("variant"), ... })` plus `Schema.toTaggedUnion("type")` when union helpers are needed.
- Expected typed failure: `Schema.TaggedError`.
- Unknown boundary payload: `Schema.decodeUnknownEffect(...)`.
- Service boundary: `interface Service` plus `class UserRepo extends Context.Service<UserRepo, Service>()(...)` plus `make` returning `UserRepo.of(...)` plus `Layer.effect(UserRepo, make)`.
- Public or non-trivial internal service method: `Effect.fn("Domain.operation")`.
- Runtime configuration: `Config` recipes read in layers; override with `ConfigProvider` in tests.
- Event source: `Stream` consumed with `Stream.runForEach(...)` and forked with `Effect.forkScoped` in the owning layer.
- Queue-backed event source: `Queue` for the producer boundary, `Stream.fromQueue(...)` for consumers.
- Broadcast event source: `PubSub` / `Stream.fromPubSub(...)` or `SubscriptionRef` for latest-value state.
- Polling worker: `runPass().pipe(Effect.repeat(Schedule.spaced(...)))`, with typed pass failures handled before repeat.
- Retry transient operation: `Effect.retry(...)` / `Effect.retryOrElse(...)` with a bounded `Schedule`.
- Keyed lookup cache with TTL and concurrent-lookup dedupe: prefer `Cache.make(...)` / exit-aware `Cache.makeWith(...)` when their lifecycle and eviction model fit.
- Memoize a single effect result: `Effect.cached(...)` / `Effect.cachedWithTTL(...)`.
- Batch N keys into one backend call (only when a real batch endpoint exists): `Effect.request(...)` + `RequestResolver`.
- HTTP request in an Effect application: prefer Effect `HttpClient` plus request/response schema decoding.
- HTTP transient retry: `HttpClient.retryTransient(...)`.
- Time-sensitive test: `TestClock`, not real sleeping.
- Concurrent/background test synchronization: `Deferred`, `Queue`, `Latch`, `Ref`, or explicit test hooks.

## Boundary Rules

- Keep HTTP handlers thin: decode input, read context, call services, map typed errors to transport responses.
- Keep business rules in services or domain functions, not transport handlers.
- Wrap HTTP clients, SDKs, CLIs, and external integrations in named effects at adapter boundaries.
- Decode persisted rows with Schema or SQL-specific helpers when values are not trivially trusted.
- Keep provider/network calls outside authoritative database transactions.
- Catch or retry only when the current boundary has a truthful response.
- Retry only when the operation has proven idempotency.
- Let exhausted failures remain visible unless the boundary has a real fallback.

## Do Nots

- Do not use `as any`, non-null assertions, or unchecked casts to silence Effect typing problems.
- Do not introduce `Schema.Class` or `Schema.TaggedClass` as default app data-modeling patterns.
- Do not hand-roll `_tag` error classes when `Schema.TaggedError` fits.
- Do not use cause-level recovery when typed-error recovery is enough.
- Do not use `Layer.mergeAll(...)` or `provideMerge(...)` as blind make-it-compile tools.
- Do not hide required application authority, credentials, persistence, transports, or external services behind `Context.Reference` defaults.
- Do not add arbitrary `Effect.sleep(...)` to tests when a deterministic synchronization primitive is available.
- Do not hand-roll Map/TTL/prune caches or in-flight dedupe when `effect/Cache` fits.
