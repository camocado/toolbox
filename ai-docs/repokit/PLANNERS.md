# Planners and checks

## Planners

Every command that changes files plans and commits through the Draft. A handler never reads the dry run and never runs a tool itself: it calls a planner, confirms or stops, then commits. `commands/PkgRm.ts` is a short example.

- **A planner refuses before it holds anything** (`repo/Plan.ts`), so a yes is never followed by a refusal, and a commit fails only when the disk or a tool does.
- **The order of `runRules` matters**: publish fields are derived from `exports`, so internals are blocked first, and the rules that add `exports` for source imports come after. A planner that changes a package ends with the same rules through `sync`, which applies the fixes and drops the Findings. The rules about the Repo itself, the `peers` catalog, the `vite` override and cycles, fix nothing, so only `Plan.check` runs them.
- **Every file is read through the Draft** (`Members`), so a step sees what earlier steps changed, committed or not. A package created this run isn't listed: `Members.at` reads it. The one exception is whether a file is a symlink, or isn't text, which `repo/internal/rename.ts` asks the disk: the Draft reads through a symlink, and gives any file as a string.
- **Tools run after the plan, in one place** (`withTools` in `repo/Repo.ts`): `vp install` when the plan relinks, then `vp fmt` over each written file. Under `--no-install` both are left to the user, since the format loads config only the install links.
- **`RepoError.draftFailed`** goes on every handler that commits, so a file the Draft couldn't read or write is printed as `FileSystemFailed`.

## Checks

A new check is its own command, the `check` of its group, and is added to `doctor`, which labels it with the group's name (`Check.named`).

- **A check that finds nothing says what holds**, as `[pass]` lines (`commands/internal/passed.ts`), so a healthy `doctor` run shows each check ran. `Draft.outputText` alone prints nothing for an empty Result.
- **`dts check`** runs the compiler that built the declarations, once over every public Library, with options of its own (`repo/Declarations.ts`): it stands in for a strict consumer, so no Repo sets them. It writes its config to the system's temp folder, where no other tool reads it, and leaves out errors in a dependency's declarations, which nothing in the Repo can fix. A syntax error in one stops the compiler from checking any types, so each run includes a file with a known type error (`CANARY`): when it isn't reported, the check fails.
- **`pkg check`** runs its rules over every package, two over the workspace file, the `peers` catalog and the `vite` override, and one over how the packages depend on each other, cycles. That one runs last, so it sees what the fixes leave.
