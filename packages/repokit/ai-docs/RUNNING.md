# Running rk

## Every run

- **Pass `--no-input`.** A question then fails at once, and the error gives the whole command to run instead, with a `<placeholder>` for each value to fill in:

  ```text
  ERROR
    no prompt can be answered here, so pass --kind. Available: library, cli
    rk pkg add --no-input <name> --kind <kind> --visibility <visibility>
  ```

  Fill them in and run it. A value only some runs need, such as `--link` for a CLI, is named by a second refusal, once the others are given.
- **Add `--json` to read the Result from a program.** Its paths are absolute, where text shows them from the Repo's root.
- **Read the exit code first.**

  | Code | Read |
  | --- | --- |
  | 0 | stdout, for the Result. stderr may hold a `[next]` line, what to do now, and the output of the tools `rk` ran |
  | 1 | stderr, for the error, as text even under `--json`. stdout holds no Result: it is empty, or holds help when the command line didn't parse |

- **Run it from anywhere in the Repo.** `Could not find .rk/settings.json` means the Repo isn't set up: `rk init` needs its two scopes, which are for the person to choose.

## Changing the Repo

- **Preview with `--dry-run`.** It gives the Result the real run would, with `"dryRun": true`: `changes`, each file it would create, update or remove, a folder that goes whole being one, and `runs`, the tools it would run after.
- **Use `rk` rather than editing by hand** to add, publish or remove a package, or to have one depend on another. It refuses what would break the Repo, such as a cycle, and changes every file the change touches.
- **`rk pkg` and `rk dep` commands install and format after they write.** `--no-install` leaves both to you: they are in the Result's `userRuns`, and in the `[next]` line.
- **Adding a dependency to a CLI**: pass `--dev`. A CLI lists everything in `devDependencies`, since a public one's bundle holds it all.

## Deleting

`rk pkg rm`, `rk dep rm`, `rk ai-doc area rm` and `rk ai-doc clean` ask before they delete, so without a terminal they need `--auto-confirm`. A dry run doesn't ask.

- **See what would go first.** `rk ai-doc clean --dry-run` lists every file. `rk pkg rm` and `rk ai-doc area rm` name only the folder, so list what is in it yourself, with the files git ignores.
- **Show the person that list before `rk ai-doc clean` or `rk ai-doc area rm`**, unless they asked for exactly that deletion. git ignores what is in inboxes, outboxes and temp folders, so nothing brings it back.

## Running it again

- **Already done is a success** for `rk dep add` and `rk pkg make-public`: they exit 0 and change nothing. `make-public` renames the package into the Public scope, so name it by its new name the second time: the old one is no longer found.
- **`rk pkg add` refuses a name or folder that is taken.** When an earlier run was cut short, look at what it left before you delete anything.

## Before you finish

Run `rk doctor --no-input` after changing packages, dependencies or docs. When it fails, go to [FINDINGS.md](./FINDINGS.md).
