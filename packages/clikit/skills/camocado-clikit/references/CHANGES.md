# Changing files and checking

[Add.ts](../examples/todo/src/commands/Add.ts), `todo add`, writes a file, and [Check.ts](../examples/todo/src/commands/Check.ts), `todo check`, is a check with `--fix`.

## The Draft

The **Draft** holds the changes a command makes to files until it commits them: a real run writes them, and a dry run only lists them. A command reads and writes through `Draft.Draft`, then commits, and returns what the commit gives.

- **Read through the Draft too.** Its reads see what this run has changed. Effect's `FileSystem` reads the disk, where nothing is written yet.
- **Make every write through it.** One made with `FileSystem` happens in a dry run as well.
- **Commit once, last**, after everything that can fail, so a run that fails leaves nothing written.
- **Commit even when there was nothing to change**: the Result then has no changes in it. `Draft.outputText` then prints nothing, so say in the command's own text why there was nothing to do.
- **Paths are absolute.** Join them to `CliKit.Root`, the folder the CLI was run in, or the one its `rootMarker` marks.
- **Something to run once the files are written**, such as an install, is an After-commit action: `draft.afterCommitAction`, before the commit. A dry run lists it and runs nothing. Run directly, it would run in a dry run, and before the files are there. Queue it only when the run changed something that needs it: `draft.changes` gives the changes held so far, such as the files to format. Its `leaveToUser` option leaves it to the person, and `Draft.outputAdvice` tells them. It may fail only with an error that has a `userMessage` (`Draft.AfterCommitError`), so map a `PlatformError` to one of the CLI's own. When one fails, the changes stay, and the commit fails with `CliKitError.AfterCommitFailed`: it prints that error's message, each change made, and what is left to run, so a command adds nothing.

## Dry runs

- **Declare `DryRun.flag` as `dryRun` and pipe the command through `DryRun.provide`.** The Draft does the rest: the handler takes the same path either way, and the Result is the one a real run gives, with `dryRun: true`.
- **Code that has an effect outside the Draft**, such as a request to a server, reads `DryRun.DryRun` and skips it. A dry run has no default, so a command that forgets to provide it doesn't compile.

## JSON files

- **`Json.edit` changes a JSON file**, with or without comments, and rewrites only what changed. `JSON.stringify` through `writeFileString` loses the comments and layout.
- **Give back a new value.** The function you pass gets the file's value and returns the one it should have. Return the same value to change nothing: that is also why a value changed in place writes nothing.
- **What it reads is any JSON.** Narrow it before using it, as `isTasks` does in [Check.ts](../examples/todo/src/commands/Check.ts).

## Checks

A **Check** changes nothing and fails listing every Finding, so CI can run it; under `--fix` it fixes what it can, and fails only on what is left. A **Finding** is what is wrong at a location, with its fix: automatic, which `--fix` makes, manual, which a person has to, or unknown. Each thing a Check looks for is a **Rule**.

A Check has one handler, with and without `--fix`. Declare `Check.flag` as `fix`, pipe the command through `Check.provide`, and the handler through `Check.failOnFindings` before `Output.command`.

- **The fix is the condition.** Give `findings.fix` the change that would put things right, and run it every time: there is a Finding when it changes a file, and none when it doesn't. Testing for the problem apart from the fix lets the two come to disagree.
- **`findings.report` is for what `--fix` can't decide.** Say what to do with `Findings.manual`, or give `Findings.unknown` when the Check can't tell.
- **A Rule that can find several things, or none, gives `Findings.reportAll` the list.**
- **`Findings.keepFile` is the fix for a file whose whole text the Check decides**, such as a license copied into each package. It takes a problem for a file that is missing and one for a file that differs. For part of a file, give `findings.fix` an edit.
- **A problem says only what is wrong.** What to do goes in the fix.
- **Leave `fix` to `Check.provide`**: the handler does the same with and without it, since a run without it is a dry run.
- **Give it no `--dry-run`**: without `--fix`, it already shows what `--fix` would do.
- **A Check that changes no files** leaves out `Check.flag`, `Check.provide` and the Draft. It returns a Result of its own, with no `dryRun` or `changes` field.
- **Several Checks in one command** each go through `Check.named`, share one Draft, and commit once, after the last.

A Check that is written wrong dies, with an error saying which mistake it made:

- It changed a file outside `findings.fix`.
- One Rule fixed a file and another put it back.
- It found something fixable, and the command doesn't declare `Check.flag`.
