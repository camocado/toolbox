# Toolbox

## Language

### CLIs

**repokit**:
The CLI that manages a Repo, built on CliKit and invoked as `rk`.
_Avoid_: dev CLI, repo CLI

**CliKit**:
The base a command-line tool is built on: how a run starts, prints, prompts, changes files and fails, whatever its commands do.
_Avoid_: CLI core, framework, CLI base

**Draft**:
The changes a command has made to files but not yet written: a dry run shows it, a commit writes it.
_Avoid_: plan, changeset, diff, staging

**After-commit action**:
A step a command runs once its Draft is committed, such as an install or a format, and lists in a dry run.
_Avoid_: follow-up, hook, post-hook

**Finding**:
What is wrong at a location, and its fix: one `--fix` makes, one a person has to, or unknown.
_Avoid_: issue, diagnostic

**Rule**:
One thing a check looks for, with the message its Findings give.
_Avoid_: condition, validation

**Check**:
A run that changes nothing and fails listing every Finding, so CI can run it. Given `--fix`, it fixes what it can and fails only on what is left.
_Avoid_: lint, verify

**Result**:
What a command gives back when it succeeds: printed as text for people, or as one JSON value under `--json`. A failure is never a result.
_Avoid_: output, response

**Repo**:
The repository repokit, or another CLI on CliKit, works in: one root, its packages, and how they depend on each other.
_Avoid_: workspace, monorepo, project

**Repo dependency**:
One package of a Repo depending on another package of the same Repo, declared with the `workspace:` protocol rather than a version from npm.
_Avoid_: workspace dependency, local dependency, internal dependency

**Workspace pattern**:
One of the folder patterns a Repo lists its packages with, such as `packages/*`. Each package is matched by one or more.
_Avoid_: glob, workspace glob, package folder

**Managed package**:
A package `rk` may create, make public or remove: one under `packages/`, at any depth, so one in a group folder such as `packages/tooling/` too.
_Avoid_: managed pattern, managed folder, managed workspace

**App**:
A package under `apps/`, at any depth: it is deployed, never published, and may depend on other packages, but nothing depends on it.
_Avoid_: application, import-only package, service

**AI docs**:
The Markdown files that tell agents about a Repo and its Public packages: those in `ai-docs/`, and in `work/` the ones every area shares and each area's own.
_Avoid_: agent docs, knowledge base

**Area**:
A part of a Repo's work outside the code, such as `finance`, in `work/<area>/`, with AI docs, an inbox, an outbox and a temp folder of its own.
_Avoid_: domain, section, workspace

**Router**:
A folder of AI docs' `+router.md`, which tells an agent what is in the folder and when to open each: an entry for each, in its block between `<!-- router -->` and `<!-- /router -->`.
_Avoid_: table of contents, index, ROUTER.md

**Toolchain**:
The tools a Repo uses, found from the Repo itself: its package manager, and others such as a formatter.
_Avoid_: tooling, environment

**Private scope**:
The npm scope a Repo's private packages are named under. Always set, by `rk init`, and changed with `rk config`.
_Avoid_: workspace scope, internal scope

**Public scope**:
The npm scope a Repo's public packages publish under. Always set, by `rk init`, even before any package is public, and changed with `rk config`.
_Avoid_: npm scope, publish scope

**Public package**:
A package published to npm under the Public scope, so other Repos can install it.
_Avoid_: published package, external package

**Usage docs**:
The AI docs a Public package ships, for agents using it in another Repo: the `ai-docs/` folder in the package itself. The root `ai-docs/` is about working on the Repo, and never ships.
_Avoid_: agent docs, consumer docs, LLMS.md

**Library**:
A package other code imports: it ships one module for each of its own, with their types and source beside them.
_Avoid_: lib, module package

**CLI**:
A package that is only run, never imported. A public one ships one bundle with every dependency inside, so it installs with none; a private one runs from its source.
_Avoid_: tool, binary, executable, app

**Source folder**:
A folder in a package's `src/` that groups some of its modules, such as `src/repo/`. The internal modules it owns are in its own `internal/`, `src/repo/internal/`, even when another source folder imports one.
_Avoid_: area (a part of a Repo's work outside the code), submodule

**Starter**:
The starting files for a new package of one kind: its source and tests, never its config.
_Avoid_: template, scaffold, boilerplate

**Release**:
One new version of every Public package, staged on npm by CI and live only once the operator approves it.
_Avoid_: publish, deploy

**Run mode**:
How one run behaves whatever its command: whether it prints JSON (`--json`) and whether it may prompt (`--no-input`).
_Avoid_: global flags, output mode

**Suggested parameter**:
A flag or argument the command to run instead names as a placeholder whenever it is missing, because the command asks for it whenever it was not given.
_Avoid_: askable parameter, prompted parameter, interactive flag, optional flag

**Question block**:
A run's questions, set apart on stderr as one block: padding before the first question, a gap between questions, and, after the last answer, padding, the Result separator and padding below it. Each is set per CLI with `Spacing`.
_Avoid_: prompt section, question group

**Result separator**:
The line that closes a Question block on stderr, before the Result or the error, so what the person answered reads apart from what the command did. `---` unless the CLI sets its own, or none.
_Avoid_: divider, answer separator, rule
