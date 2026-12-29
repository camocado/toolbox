# Changing files and checking

## The Draft

A command changes files through the Draft, never by writing them itself ([ADR-0005](../_adrs/0005-clis-build-on-clikit.md)). `Draft.ts` is the contract and its one layer, over Effect's `FileSystem`, and `internal/heldChanges.ts` how it works: held changes, reads that see them, after-commit actions and `commit`. `TestDraft` is that layer over `TestFileSystem`, the files in memory.

- **A Draft layer of a CLI's own isn't supported.** Only `HeldChanges` tells a check what each fix changed, so it is made public again only when a CLI needs to change files somewhere other than the disk.
- **A command that needs no after-commit action when nothing changed queues none.**
- **An after-commit action that fails leaves the changes made**, so `AfterCommitFailed` lists them itself: a run that fails prints no Result, and the person would otherwise not know a file was written.
- **A command that formats what it wrote asks the Draft**, with `changes`, as repokit's `PlanTools.ts` does.
- `test/Draft.test.ts` covers the Draft over files in memory, and `test/DraftFileSystem.test.ts` over a real temporary folder. `test/TestFileSystem.test.ts` runs one suite over both kinds of file, so what the fake does is what Node does: a method added to it gets its tests there. A file-changing CLI needs CliKit alone: the release check runs one from `node_modules` to prove it.

## Editing JSON

`Json.edit` keeps comments and layout (`Json.ts`). Each edit is read back before it is held, and one that doesn't give the value asked for is written whole instead (`internal/jsonText.ts`).

## Checks

A check changes nothing and fails listing what it found; `--fix` has it fix what it can. The handler is the same for both and never reads the flag: the example is `Check.ts`'s, and `Findings.ts` has the rules' side.

- **The fix is the check.** `findings.fix` runs a rule's fix against the Draft and reports each file that changes, so no separate condition can disagree with it. Only `findings.fix` gives an automatic Finding, so passing one to `findings.report` doesn't compile.
- **`keepFile` and `reportAll` are functions over the service**, as `Json.edit` is over the Draft, so `Findings.Service` holds only what `Findings.make` builds. A helper rules share goes beside them, and one with a convention in it stays in the CLI.
- **Two mistakes in a rule are defects**, caught before anything is written: changing a file outside a fix, and a fix whose file ends up as it was because another rule put it back (`internal/draftWatch.ts`).
- **A checking command takes no `--dry-run`**: its Findings already name each file `--fix` would write.
- **A check that changes no files**, such as repokit's `jsdoc check`, returns a Result of its own, takes neither `Check.flag` nor `Check.provide`, and fails only on what it reported.
- **Several checks in one command**, such as repokit's `doctor`, share one Draft committed after the last, so a check that can't run fails with its own error and leaves nothing written.
