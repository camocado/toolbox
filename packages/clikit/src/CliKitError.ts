/**
 * CliKit's own errors, shaped like Effect's `CliError`s.
 *
 * Each carries a type-id field that `isCliKitError` checks, a plain `message`
 * built from its fields, and that message as Effect's `userMessage`, so
 * `Command.run` prints it under its `ERROR` heading. They exit with Effect's
 * default code of 1, but for `AfterCommitFailed`, which keeps the code of the
 * error it is for. `CurrentFolderDeleted` has no `userMessage`: `CliKit.layer`
 * prints it, the same way, before `Command.run` starts. `Json.InvalidJson` lives
 * in `Json`, and `isCliKitError` doesn't recognise it.
 *
 * An application's own errors are `Schema.TaggedError`s of the same form,
 * with its own type ID, that set `userMessage` the same way, with no CliKit
 * base.
 *
 * @since 1.0.0
 */
import * as Predicate from "effect/Predicate";
import * as Runtime from "effect/Runtime";
import * as Schema from "effect/Schema";
import * as CliError from "effect/cli/CliError";
import * as Param from "effect/cli/Param";
import * as Change from "./Change.ts";
import { labels } from "./internal/checkNames.ts";
import * as CommandToRun from "./internal/commandToRun.ts";
import * as FindingSchemas from "./internal/findingSchemas.ts";

const TypeId = "~@camocado/clikit/CliKitError";

/**
 * One of CliKit's own errors.
 *
 * @category models
 * @since 1.0.0
 */
export type CliKitError =
  | CurrentFolderDeleted
  | MissingInput
  | EmptyChoices
  | ProcessFailed
  | AfterCommitFailed
  | CheckFailed;

/**
 * The failures of running a tool that must exit successfully.
 *
 * @category errors
 * @since 1.0.0
 */
export type ProcessFailed = ProcessNotStarted | ProcessExited | ProcessKilled;

/**
 * Checks whether a value is one of CliKit's own errors.
 *
 * **When to use**
 *
 * Use to tell CliKit's errors apart from an application's own, such as in a
 * formatter that treats them differently.
 *
 * **Example** (Recognising a CliKit error)
 *
 * ```ts
 * import * as CliKitError from "@camocado/clikit/CliKitError"
 *
 * CliKitError.isCliKitError(CliKitError.EmptyChoices.make({ what: "packages" })) // => true
 * CliKitError.isCliKitError(new Error("no")) // => false
 * ```
 *
 * @category guards
 * @since 1.0.0
 */
export const isCliKitError = (u: unknown): u is CliKitError => Predicate.hasProperty(u, TypeId);

/**
 * The folder the CLI was run in has been deleted, so there is no `CliKit.Root`.
 *
 * **Details**
 *
 * `CliKit.layer` fails with it, whatever the command, once it has printed it.
 * So it has no `userMessage`, for which `Command.run` would print it again
 * where the layer is on a command.
 *
 * **Example** (The printed message)
 *
 * ```ts
 * import * as CliKitError from "@camocado/clikit/CliKitError"
 *
 * CliKitError.CurrentFolderDeleted.make({}).message
 * // => "The folder this was run in no longer exists. Run it again from one that does"
 * ```
 *
 * @category errors
 * @since 1.0.0
 */
export class CurrentFolderDeleted extends Schema.TaggedError<CurrentFolderDeleted>(
  `${TypeId}/CurrentFolderDeleted`,
)("CurrentFolderDeleted", {}) {
  readonly [TypeId] = TypeId;

  override get message() {
    return "The folder this was run in no longer exists. Run it again from one that does";
  }
}

/**
 * A prompt was needed but nobody can answer it, so the input must come as an
 * argument.
 *
 * **Details**
 *
 * `Ask` fails with it when stdin or stdout isn't a terminal, or
 * `--no-input` was given. Its message names the flag or argument that answers
 * the prompt, the choices when there were any, and the whole command to run
 * instead. Like Effect's own `CliError`s, it holds the parameter by its name
 * and kind.
 *
 * **Example** (The printed message)
 *
 * ```ts
 * import * as CliKitError from "@camocado/clikit/CliKitError"
 *
 * const error = CliKitError.MissingInput.make({
 *   param: "kind",
 *   kind: "flag",
 *   usage: "rk pkg add widget --kind <kind>",
 *   available: ["library"]
 * })
 * error.message
 * // => "no prompt can be answered here, so pass --kind. Available: library\n  rk pkg add widget --kind <kind>"
 * ```
 *
 * @category errors
 * @since 1.0.0
 */
export class MissingInput extends Schema.TaggedError<MissingInput>(`${TypeId}/MissingInput`)(
  "MissingInput",
  {
    /** The name of the flag or argument that answers the prompt. */
    param: Schema.String,
    /** Whether `param` is a flag or an argument. */
    kind: Schema.Literals([Param.flagKind, Param.argumentKind]),
    /** The whole command to run instead: what was given, with `<placeholders>` for what is missing. */
    usage: Schema.String,
    /** The values the prompt would have offered, when it was a choice. */
    available: Schema.String.pipe(Schema.Array, Schema.optional),
    /** Whether `--no-` before the flag answers the prompt too, so the message names both. */
    negatable: Schema.optional(Schema.Boolean),
  },
) {
  readonly [TypeId] = TypeId;

  override get message() {
    const offered = this.available === undefined ? "" : `. Available: ${this.available.join(", ")}`;
    const answers =
      this.negatable === true
        ? CommandToRun.bothWays(this.param).join(" or ")
        : CommandToRun.spell({ name: this.param, kind: this.kind });
    return `no prompt can be answered here, so pass ${answers}${offered}\n  ${this.usage}`;
  }

  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A choice built when the command runs came up empty, such as `pkg rm` in a
 * repo with no packages.
 *
 * **Details**
 *
 * `Ask.Select` and `Ask.MultiSelect` fail with it whether or not anyone could pick,
 * since there is nothing to pick from.
 *
 * **Example** (The printed message)
 *
 * ```ts
 * import * as CliKitError from "@camocado/clikit/CliKitError"
 *
 * CliKitError.EmptyChoices.make({ what: "packages" }).message // => "No packages found"
 * ```
 *
 * @category errors
 * @since 1.0.0
 */
export class EmptyChoices extends Schema.TaggedError<EmptyChoices>(`${TypeId}/EmptyChoices`)(
  "EmptyChoices",
  {
    /** What was looked for, such as `packages`. */
    what: Schema.String,
  },
) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `No ${this.what} found`;
  }

  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * The tool could not be started, such as one that isn't installed.
 *
 * **Example** (The printed message)
 *
 * ```ts
 * import * as CliKitError from "@camocado/clikit/CliKitError"
 *
 * const error = CliKitError.ProcessNotStarted.make({
 *   command: "vp install",
 *   notOnPath: "vp",
 *   cause: new Error("spawn vp ENOENT")
 * })
 * error.message // => "Failed to run vp install: vp isn't on the PATH"
 * ```
 *
 * @category errors
 * @since 1.0.0
 */
export class ProcessNotStarted extends Schema.TaggedError<ProcessNotStarted>(
  `${TypeId}/ProcessNotStarted`,
)("ProcessNotStarted", {
  /** How the tool is named in the message, such as `vp install`. */
  command: Schema.String,
  /** The program, such as `vp`, when it failed to start because it isn't on the `PATH`. */
  notOnPath: Schema.optionalKey(Schema.String),
  /** The platform error. */
  cause: Schema.Defect(),
}) {
  readonly [TypeId] = TypeId;

  override get message() {
    if (this.notOnPath !== undefined) {
      return `Failed to run ${this.command}: ${this.notOnPath} isn't on the PATH`;
    }
    const reason = Predicate.isError(this.cause) ? this.cause.message : String(this.cause);
    return `Failed to run ${this.command}: ${reason}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * The tool exited with a non-zero code.
 *
 * @category errors
 * @since 1.0.0
 */
export class ProcessExited extends Schema.TaggedError<ProcessExited>(`${TypeId}/ProcessExited`)(
  "ProcessExited",
  {
    /** How the tool is named in the message, such as `vp install`. */
    command: Schema.String,
    /** The tool's exit code. */
    exitCode: Schema.Int,
  },
) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.command} exited with ${this.exitCode}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/**
 * A signal stopped the tool, such as one the system killed for the memory it
 * used.
 *
 * **Example** (The printed message)
 *
 * ```ts
 * import * as CliKitError from "@camocado/clikit/CliKitError"
 *
 * const error = CliKitError.ProcessKilled.make({ command: "vp install", signal: "SIGKILL" })
 * error.message // => "vp install was stopped by SIGKILL"
 * ```
 *
 * @category errors
 * @since 1.0.0
 */
export class ProcessKilled extends Schema.TaggedError<ProcessKilled>(`${TypeId}/ProcessKilled`)(
  "ProcessKilled",
  {
    /** How the tool is named in the message, such as `vp install`. */
    command: Schema.String,
    /** The signal's name, such as `SIGKILL`. */
    signal: Schema.String,
  },
) {
  readonly [TypeId] = TypeId;

  override get message() {
    return `${this.command} was stopped by ${this.signal}`;
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** How a change that was made reads in a message, its path absolute as in every error's fields. */
const changeLine = Change.Change.match({
  Create: ({ path }) => `created ${path}`,
  Update: ({ path }) => `updated ${path}`,
  Remove: ({ path }) => `removed ${path}`,
});

/**
 * An After-commit action failed, such as an install, once the Draft's changes
 * were made.
 *
 * **Details**
 *
 * `Draft.commit` fails with it. The changes stay, and a run that fails prints no
 * Result, so its message lists them, and then what is left to run: the action
 * that failed, those after it, which don't run, and any left to the user.
 *
 * **Example** (The printed message)
 *
 * ```ts
 * import * as CliKitError from "@camocado/clikit/CliKitError"
 *
 * const error = CliKitError.AfterCommitFailed.make({
 *   problem: "vp install exited with 1",
 *   changes: [{ _tag: "Create", path: "/repo/package.json" }],
 *   userRuns: ["vp install", "vp fmt"],
 *   cause: CliKitError.ProcessExited.make({ command: "vp install", exitCode: 1 })
 * })
 * error.message
 * // => "vp install exited with 1\n  These changes were already made:\n    created /repo/package.json\n  Left to run: vp install, then vp fmt"
 * ```
 *
 * @category errors
 * @since 1.0.0
 */
export class AfterCommitFailed extends Schema.TaggedError<AfterCommitFailed>(
  `${TypeId}/AfterCommitFailed`,
)("AfterCommitFailed", {
  /** What went wrong, as the action's own error says it to a person. */
  problem: Schema.String,
  /** The changes made, in the order they were. */
  changes: Schema.Array(Change.Change),
  /** The After-commit actions left for the user to run, in order. */
  userRuns: Schema.Array(Schema.String),
  /** The error the action failed with. */
  cause: Schema.Defect(),
}) {
  readonly [TypeId] = TypeId;

  override get [Runtime.errorExitCode]() {
    return Runtime.getErrorExitCode(this.cause);
  }

  override get message() {
    const made =
      this.changes.length === 0
        ? []
        : [
            "These changes were already made:",
            ...this.changes.map((change) => `  ${changeLine(change)}`),
          ];
    return [this.problem, ...made, `Left to run: ${this.userRuns.join(", then ")}`].join("\n  ");
  }
  override get [CliError.userMessage]() {
    return this.message;
  }
}

/** What to print under a Finding's problem about its fix, a line each. */
const fixLines = FindingSchemas.Fix.match({
  Automatic: ({ lines }) => lines,
  Manual: ({ advice }) => [advice],
  Unknown: () => [],
});

/**
 * A check found something out of place.
 *
 * **Details**
 *
 * `Check.failOnFindings` fails with it. Its message is enough to act on:
 * every Finding left, then how many there are
 * and the command that fixes those it can. A Finding is `[location]: problem`,
 * led by `(check)` when it names the check it came from, padded so locations line
 * up, with the problem's later lines and then its fix indented under it.
 *
 * **Example** (The printed message)
 *
 * ```ts
 * import * as CliKitError from "@camocado/clikit/CliKitError"
 *
 * const error = CliKitError.CheckFailed.make({
 *   findings: [
 *     {
 *       location: "a.txt",
 *       problem: "doesn't match its source",
 *       fix: { _tag: "Automatic", lines: ["--fix rewrites it"] }
 *     }
 *   ],
 *   command: "rk pkg check",
 *   fixCommand: "rk pkg check --fix"
 * })
 * error.message
 * // => "[a.txt]: doesn't match its source\n    --fix rewrites it\n  rk pkg check: 1 problem found, 1 fixable with rk pkg check --fix"
 * ```
 *
 * @category errors
 * @since 1.0.0
 */
export class CheckFailed extends Schema.TaggedError<CheckFailed>(`${TypeId}/CheckFailed`)(
  "CheckFailed",
  {
    /** Every Finding left, the fixable ones first. */
    findings: Schema.Array(FindingSchemas.Finding),
    /** The command that checked, by its path, such as `rk pkg check`. */
    command: Schema.String,
    /** The whole command that fixes the fixable Findings, when there are any. */
    fixCommand: Schema.optional(Schema.String),
  },
) {
  readonly [TypeId] = TypeId;

  override get message() {
    const count = this.findings.length;
    const fixable = this.findings.filter(({ fix }) =>
      FindingSchemas.Fix.guards.Automatic(fix),
    ).length;
    const label = labels(this.findings.flatMap(({ check }) => check ?? []));
    const fix = this.fixCommand === undefined ? "" : `, ${fixable} fixable with ${this.fixCommand}`;
    return [
      ...this.findings.map(
        ({ check, location, problem, fix }) =>
          // Later lines sit deeper than the next Finding, so each reads as one.
          `${check === undefined ? "" : label(check)}[${location}]: ${[problem, ...fixLines(fix)].join("\n").replaceAll("\n", "\n    ")}`,
      ),
      `${this.command}: ${count} problem${count === 1 ? "" : "s"} found${fix}`,
    ].join("\n  ");
  }

  override get [CliError.userMessage]() {
    return this.message;
  }
}
