---
name: camocado-repokit
description: "Running rk, the CLI of @camocado/repokit that manages a Repo of TypeScript packages on pnpm and Vite+. Use before adding, renaming, publishing or removing a package, changing which packages depend on each other, or acting on what rk doctor reports."
---

# rk

`rk`, from `@camocado/repokit`, manages a **Repo**: TypeScript packages in one repository, installed with pnpm and run by Vite+, its root marked by `.rk/settings.json`. It creates packages and makes them public, keeps their `package.json` and `tsconfig.json` right for how each is built, manages which packages depend on each other, and checks the `.d.ts` files public Libraries ship, the examples in doc comments, the AI docs (the Markdown files that tell agents about the Repo, in `ai-docs/` and `work/`), the links in Markdown and the comments that turn lint rules off. `rk doctor` runs every check.

`rk --help` lists the commands, and `rk <command> --help` gives each one's flags and examples. The README, `node_modules/@camocado/repokit/README.md`, says what a Repo needs, and how `rk` is installed and set up.

## Every run

- **Run it as `vp exec rk`, or `pnpm exec rk`**, from anywhere in the Repo. `Could not find .rk/settings.json` means the Repo isn't set up: `rk init` needs its two scopes, which are for the person to choose: the npm scope its private packages are named under, and the one its Public packages publish under.
- **Pass `--no-input`.** A question then fails at once, and the error gives the whole command to run instead, with a `<placeholder>` for each value to fill in:

  ```text
  ERROR
    no prompt can be answered here, so pass --kind. Available: library, cli
    rk pkg add --no-input <name> --kind <kind> --visibility <visibility>
  ```

  Fill them in and run it. A value only some runs need, such as `--link` for a CLI, is named by a second refusal, once the others are given.
- **Add `--json` to read the Result from a program.** The Result is what a command gives back when it succeeds. Its paths are absolute, where text shows them from the Repo's root.
- **Read the exit code first.**

  | Code | Read |
  | --- | --- |
  | 0 | stdout, for the Result. stderr may hold a `[next]` line, what to do now, and the output of the tools `rk` ran |
  | 1 | stderr, for the error, as text even under `--json`. stdout holds no Result: it is empty, or holds help when the command line didn't parse |

## Changing the Repo

- **Preview with `--dry-run`.** It gives the Result the real run would, with `"dryRun": true`: `changes`, each file it would create, update or remove, a folder that goes whole being one, and `runs`, the tools it would run after.
- **Use `rk` rather than editing by hand** to add, publish or remove a package, or to have one depend on another. It refuses what would break the Repo, such as a cycle, in `devDependencies` too, and changes every file the change touches.
- **`rk pkg make-public` renames the package in every text file git doesn't ignore**, docs and CI workflows included, so it needs a git repository. It leaves `pnpm-lock.yaml` to the install, and the skills in `.agents/skills/` and `.claude/skills/` to `skills sync`: run that after, when the package ships a skill, rather than edit them. Look for the old name in files git ignores. It refuses a package whose name has no scope: give it one by hand first.
- **Renaming a package is by hand**, its folder with it: follow Renaming a package in [references/FINDINGS.md](references/FINDINGS.md).
- **`rk pkg` and `rk dep` commands install and format after they write.** `--no-install` leaves both to you: they are in the Result's `userRuns`, and in the `[next]` line.
- **A CLI lists every dependency in `devDependencies`**, since a public one's bundle holds them all, private packages included. `rk dep add` does that by itself for a public CLI, and `rk pkg make-public` moves a private one's `dependencies` there.

## Deleting

`rk pkg rm`, `rk dep rm`, `rk ai-doc area rm` and `rk ai-doc clean` ask before they delete. An area is a part of the Repo's work outside the code, such as `finance`, in `work/<area>/`, with AI docs, an inbox, an outbox and a temp folder of its own. All four ask, so without a terminal they need `--auto-confirm`. A dry run doesn't ask.

- **See what would go first.** `rk ai-doc clean --dry-run` lists every file. `rk pkg rm` and `rk ai-doc area rm` name only the folder, so list what is in it yourself, with the files git ignores.
- **Show the person that list before `rk ai-doc clean` or `rk ai-doc area rm`**, unless they asked for exactly that deletion. git ignores what is in inboxes, outboxes and temp folders, so nothing brings it back.

## Running it again

- **Already done is a success** for `rk dep add` and `rk pkg make-public`: they exit 0 and change nothing. `make-public` renames the package into the Public scope, so name it by its new name the second time: the old one is no longer found.
- **`rk pkg add` refuses a name or folder that is taken.** When an earlier run was cut short, look at what it left before you delete anything.

## Before you finish

Build, then run `rk doctor --no-input`, after changing packages, dependencies or docs. When it fails, read [references/FINDINGS.md](references/FINDINGS.md) before you fix anything: it says what `rk` holds each package to, and which fix to pick.

When the Repo lints with `@camocado/oxlint`, its README, `node_modules/@camocado/oxlint/README.md`, says what each `camocado/` rule catches.
