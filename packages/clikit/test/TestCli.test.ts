import * as NodeFs from "node:fs";
import * as NodeOs from "node:os";
import { NodeServices } from "@effect/platform-node";
import { describe, expect, it } from "@effect/vitest";
import {
  Cause,
  Config,
  Console,
  Effect,
  Exit,
  FileSystem,
  Option,
  Schema,
  Stdio,
  Stream,
} from "effect";
import { CliError, Command, Flag } from "effect/cli";
import { TestTerminal } from "effect/testing";
import * as Ask from "@camocado/clikit/Ask";
import * as CliKit from "@camocado/clikit/CliKit";
import * as Style from "@camocado/clikit/Style";
import * as TestCli from "@camocado/clikit/testing/TestCli";

/** `TestCli.run` over a toy CLI, started as a CLI's entry point starts it. */

class Refused extends Schema.TaggedError<Refused>()("Refused", {}) {
  override get message() {
    return "the toy won't go";
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

const nameFlag = Flag.String("name").pipe(Flag.optional, Ask.ifMissing);

const toy = Command.make("toy").pipe(
  Command.withSubcommands([
    Command.make("greet", { name: nameFlag }, ({ name }) =>
      Effect.gen(function* () {
        const answer = yield* Ask.String({ param: nameFlag, provided: name, message: "Name?" });
        yield* Console.log(`Hello, ${answer}!`);
        yield* Console.error("said hello");
      }),
    ),
    Command.make("blank", {}, () => Console.log("")),
    Command.make("root", {}, () => Effect.flatMap(CliKit.Root, Console.log)),
    Command.make("shout", {}, () =>
      Effect.flatMap(Style.Style, (style) => Console.log(style.bold("hey"))),
    ),
    Command.make("refuse", {}, () => Effect.fail(new Refused())),
    Command.make("crash", {}, () => Effect.die("boom")),
    Command.make("pipe", {}, () =>
      Effect.gen(function* () {
        const stdio = yield* Stdio.Stdio;
        yield* Console.log("first");
        yield* Stream.run(Stream.make("sec", new TextEncoder().encode("ond\n")), stdio.stdout());
        yield* Stream.run(Stream.make("aside\n"), stdio.stderr());
        yield* Console.log("third");
      }),
    ),
    Command.make("home", {}, () =>
      Effect.flatMap(Config.option(Config.String("HOME")), (home) =>
        Console.log(Option.isSome(home)),
      ),
    ),
    Command.make("read", {}, () =>
      Effect.flatMap(FileSystem.FileSystem, (fs) =>
        Effect.flatMap(fs.readFileString("/held"), Console.log),
      ),
    ),
  ]),
  CliKit.withRunMode,
);

const program = Command.run(toy, { version: "1.2.3" }).pipe(Effect.provide(CliKit.layer()));

it.layer(NodeServices.layer)("TestCli.run", (it) => {
  describe("a question", () => {
    it.effect("is answered by the keys its terminal scripts", () =>
      Effect.gen(function* () {
        const terminal = TestTerminal.inputText("Ada\n");
        const result = yield* TestCli.run(program, { args: ["greet"], terminal });
        expect(result.code).toBe(0);
        expect(result.stdout).toBe("Hello, Ada!");
      }),
    );

    it.effect("is cancelled once the keys run out, as on Ctrl-C", () =>
      Effect.gen(function* () {
        const result = yield* TestCli.run(program, { args: ["greet"], terminal: Effect.void });
        expect(result.code).toBe(130);
        expect(result.stdout).toBe("");
      }),
    );

    it.effect("can't be asked without a terminal", () =>
      Effect.gen(function* () {
        const result = yield* TestCli.run(program, { args: ["greet"] });
        expect(result.code).toBe(1);
        expect(result.stderr).toContain("no prompt can be answered here, so pass --name");
        expect(result.written.map(({ to }) => to)).not.toContain("terminal");
      }),
    );
  });

  describe("the machine", () => {
    it.effect("starts the run in cwd", () =>
      Effect.gen(function* () {
        const cwd = NodeFs.realpathSync(NodeOs.tmpdir());
        expect((yield* TestCli.run(program, { args: ["root"], cwd })).stdout).toBe(cwd);
      }),
    );

    it.effect("starts it in the process's own directory without one", () =>
      Effect.gen(function* () {
        const here = NodeFs.realpathSync(process.cwd());
        expect((yield* TestCli.run(program, { args: ["root"] })).stdout).toBe(here);
      }),
    );

    it.effect("shows colour only when told to", () =>
      Effect.gen(function* () {
        const args = ["shout"];
        expect((yield* TestCli.run(program, { args })).stdout).toBe("hey");
        expect((yield* TestCli.run(program, { args, colors: true })).stdout).toBe(
          "\u001b[1mhey\u001b[22m",
        );
      }),
    );

    it.effect("hides the process's environment variables", () =>
      Effect.gen(function* () {
        expect((yield* TestCli.run(program, { args: ["home"] })).stdout).toBe("false");
      }),
    );

    it.effect("has the file system the test provides", () =>
      Effect.gen(function* () {
        const result = yield* TestCli.run(program, { args: ["read"] }).pipe(
          Effect.provide(FileSystem.layerNoop({ readFileString: () => Effect.succeed("held") })),
        );
        expect(result.stdout).toBe("held");
      }),
    );
  });

  describe("a run that fails", () => {
    it.effect("gives its exit code, its Exit and what it printed", () =>
      Effect.gen(function* () {
        const result = yield* TestCli.run(program, { args: ["refuse"] });
        expect(result.code).toBe(1);
        expect(Option.getOrUndefined(Exit.findErrorOption(result.exit))).toBeInstanceOf(Refused);
        expect(result.stderr).toContain("ERROR\n  the toy won't go");
      }),
    );

    it.effect("gives the defect it died with", () =>
      Effect.gen(function* () {
        const { code, exit } = yield* TestCli.run(program, { args: ["crash"] });
        expect(code).toBe(1);
        expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe("boom");
      }),
    );
  });

  describe("what a run wrote", () => {
    it.effect("is in order, marked with where it went", () =>
      Effect.gen(function* () {
        const { written } = yield* TestCli.run(program, {
          args: ["greet"],
          terminal: TestTerminal.inputText("Ada\n"),
        });
        const first = written.findIndex(({ to }) => to === "terminal");
        expect(written[first]?.text).toContain("Name?");
        expect(written.slice(-2)).toEqual([
          { to: "stdout", text: "Hello, Ada!" },
          { to: "stderr", text: "said hello" },
        ]);
      }),
    );

    it.effect("is its own, whatever an earlier run in the test wrote", () =>
      Effect.gen(function* () {
        const ada = yield* TestCli.run(program, { args: ["greet", "--name", "Ada"] });
        const bob = yield* TestCli.run(program, { args: ["greet", "--name", "Bob"] });
        expect([ada.stdout, bob.stdout]).toEqual(["Hello, Ada!", "Hello, Bob!"]);
        expect(bob.written).toHaveLength(2);
      }),
    );

    it.effect("tells a blank line from nothing", () =>
      Effect.gen(function* () {
        const { stdout, stderr } = yield* TestCli.run(program, { args: ["blank"] });
        expect({ stdout, stderr }).toEqual({ stdout: "\n", stderr: "" });
      }),
    );

    it.effect("includes what it sent to Stdio, such as a child process's output", () =>
      Effect.gen(function* () {
        const result = yield* TestCli.run(program, { args: ["pipe"] });
        expect(result.stdout).toBe("first\nsecond\nthird");
        expect(result.stderr).toBe("aside");
      }),
    );
  });
});
