import { fileURLToPath } from "node:url";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { describe, expect, layer } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Stream from "effect/Stream";
import * as ChildProcess from "effect/process/ChildProcess";

/**
 * A CLI's entry point, run as a process of its own: how a run ends once it is
 * out of the program `TestCli` runs, in Effect's `runMain`.
 */

const script = (path: string) => fileURLToPath(new URL(path, import.meta.url));

const TOY = script("./utils/toyBin.ts");
const TODO = script("../skills/camocado-clikit/examples/todo/src/bin.ts");

/** Loaded before a CLI, breaks how it reads its arguments, which no CLI has an error for. */
const BREAK_ARGUMENTS =
  'data:text/javascript,process.argv.slice = () => { throw new Error("no arguments") }';

/** Runs Node on `args`, and gives how it ended and what it printed. */
const node = Effect.fnUntraced(function* (args: ReadonlyArray<string>) {
  const ran = yield* ChildProcess.make(process.execPath, args);
  return yield* Effect.all(
    {
      status: ran.exitCode,
      stdout: ran.stdout.pipe(Stream.decodeText(), Stream.mkString),
      stderr: ran.stderr.pipe(Stream.decodeText(), Stream.mkString),
    },
    { concurrency: "unbounded" },
  );
});

/** A line of a stack trace. */
const TRACE_LINE = /^ +at /m;

layer(NodeServices.layer)((it) => {
  describe.each([{ extra: [] }, { extra: ["--json"] }])("with $extra", ({ extra }) => {
    it.effect.each([
      { what: "a defect", command: "die" },
      { what: "an error with no userMessage", command: "fail" },
    ])("$what exits 1 with its trace on stderr alone", ({ command }) =>
      Effect.gen(function* () {
        const { stderr, ...ended } = yield* node([TOY, command, ...extra]);
        expect(ended).toEqual({ status: 1, stdout: "" });
        expect(stderr).toContain("the toy broke");
        expect(stderr).toMatch(TRACE_LINE);
      }),
    );

    it.effect("a defect whose trace can't be printed still exits 1", () =>
      Effect.gen(function* () {
        const { status, stdout } = yield* node([TOY, "die-unprintable", ...extra]);
        expect({ status, stdout }).toEqual({ status: 1, stdout: "" });
      }),
    );

    it.effect("an error with a userMessage exits 1, printed once, with no trace", () =>
      Effect.gen(function* () {
        const { stderr, ...ended } = yield* node([TOY, "refuse", ...extra]);
        expect(ended).toEqual({ status: 1, stdout: "" });
        expect(stderr.split("the toy won't budge")).toHaveLength(2);
        expect(stderr).not.toMatch(TRACE_LINE);
      }),
    );

    it.effect("an interrupted run exits 130 and prints nothing", () =>
      Effect.gen(function* () {
        const ended = yield* node([TOY, "interrupt", ...extra]);
        expect(ended).toEqual({ status: 130, stdout: "", stderr: "" });
      }),
    );

    it.effect(
      "the Package skill's todo example exits 1 on a defect, its trace on stderr alone",
      () =>
        Effect.gen(function* () {
          const { stderr, ...ended } = yield* node([
            ...["--import", BREAK_ARGUMENTS, TODO, "list"],
            ...extra,
          ]);
          expect(ended).toEqual({ status: 1, stdout: "" });
          expect(stderr).toContain("no arguments");
          expect(stderr).toMatch(TRACE_LINE);
        }),
    );
  });
});
