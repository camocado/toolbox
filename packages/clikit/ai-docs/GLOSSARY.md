# @camocado/clikit

## Language

### A run

**Run mode**:
How one run behaves whatever its command: whether it prints JSON (`--json`) and whether it may ask (`--no-input`).
_Avoid_: global flags, output mode

**Result**:
What a command gives back when it succeeds: printed on stdout as text for people, or as one JSON value under `--json`. A failure is never a Result.
_Avoid_: output, response

**Advice**:
Lines about a Result, such as what to run next, printed on stderr after it.
_Avoid_: hint, note

**Root**:
The folder a CLI shows paths relative to: the nearest one that holds the CLI's root marker, such as `pnpm-workspace.yaml`, or the one it was run in.
_Avoid_: cwd, base directory

**Meaning**:
What a piece of a Result's text marks, such as a name, an addition or a warning, which decides its colour.
_Avoid_: colour, theme

### Asking

**Question**:
A prompt a command's handler asks when the flag or argument that answers it wasn't given.
_Avoid_: prompt (Effect's, which a Question runs), input

**Suggested parameter**:
A flag or argument every run of its command needs, so a refusal names it as a placeholder whenever it is missing.
_Avoid_: required flag, prompted parameter

**Refusal**:
The failure of a Question nobody can answer, which gives the whole command to run instead.
_Avoid_: missing-flag error

**Question block**:
A run's Questions, set apart on stderr from what is around them.
_Avoid_: prompt section

**Result separator**:
The line that closes a Question block, before the Result or the error.
_Avoid_: divider, rule

### Changing files

**Draft**:
The changes a command has made to files but not yet written: a dry run shows it, a commit writes it.
_Avoid_: plan, changeset, diff, staging

**Dry run**:
A run that commits its Draft without writing it, and gives the Result a real run would.
_Avoid_: preview, simulation

**After-commit action**:
A step that runs once the Draft is written, such as an install, and that a dry run lists.
_Avoid_: hook, post-hook, follow-up

### Checking

**Check**:
A run that changes nothing and fails listing every Finding, so CI can run it. Given `--fix`, it fixes what it can and fails only on what is left.
_Avoid_: lint, verify

**Rule**:
One thing a Check looks for, with the problem its Findings give.
_Avoid_: condition, validation

**Finding**:
What is wrong at a location, and its fix: automatic, which `--fix` makes, manual, which a person has to, or unknown.
_Avoid_: issue, diagnostic, violation

### Working in a Repo

**Repo**:
The repository a CLI works in: one root, its packages, and how they depend on each other.
_Avoid_: workspace, monorepo, project

**Repo dependency**:
One package of a Repo depending on another package of the same Repo, declared with the `workspace:` protocol.
_Avoid_: workspace dependency, internal dependency

**Workspace pattern**:
One of the folder patterns a Repo lists its packages with, such as `packages/*`.
_Avoid_: glob, package folder

**Toolchain**:
The tools a Repo uses, found from the Repo itself: its package manager, and others such as a formatter.
_Avoid_: tooling, environment
