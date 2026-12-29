# Planners and checks

A command calls the module that does its work, and that module takes what it needs from the context. The Repo's services come from one layer, in `repo/Services.ts`: add a new one there.

## Planners

Every command that changes files plans and commits through the Draft. A handler never reads the dry run and never runs a tool itself: it calls a planner, confirms or stops, then commits. `commands/PkgRm.ts` is a short example.

- **A planner refuses before it holds anything** (`repo/Plan.ts`), so a yes is never followed by a refusal, and a commit fails only when the disk or a tool does.
- **The package rules are in a module of their own** (`repo/PackageRules.ts`), with the order they run in. That matters in one place: a public CLI's runtime dependencies move to its `devDependencies` before CliKit is looked for there. A planner that changes a package ends with the same rules through `PackageRules.sync`, which applies the fixes and drops the Findings. The rules about the Repo itself, the `peers` catalog, the `vite` override and cycles, fix nothing, so only `PackageRules.check` runs them.
- **Every file is read through the Draft** (`Members`), so a step sees what earlier steps changed, committed or not. A package created this run isn't listed: `Members.at` reads it. The one exception is whether a file is a symlink, or isn't text, which `repo/internal/rename.ts` asks the disk: the Draft reads through a symlink, and gives any file as a string. Advice runs after the commit, when a dry run's package is nowhere to read, so it takes its path from the root from `Members.dirOf`.
- **Tools run after the plan, in one place** (`repo/PlanTools.ts`): a `pkg` or `dep` command runs its planner through `queueAfter`, which queues `vp install` when the plan relinks, then `vp fmt` over each file the Draft holds a write to, so a planner never says what it wrote. Under `--no-install` both are left to the user, since the format loads config only the install links.
- **`RepoError.fromPlatformError`** goes on every handler that reads or changes files, a check's included, so what the disk refused is printed as `FileSystemFailed`. What a message calls a platform method, such as "stat" for `access`, is in one table beside it. Only `repo/CompilerRun.ts` names its own, where it can say more than the platform's error, such as "the system's temp folder". A service names nothing as it loads: `Rk.make` does, for them all, except when Node can't resolve repokit's own `package.json`, which is no `PlatformError`: `internal/run.ts` names that. Where `fromPlatformError` is left out, `vpr check` fails at `unnamed` in `test/commands.test.ts`, as it does for any other failure of `rk` with no `userMessage`.
- **What rk copies comes from one service** (`repo/Templates.ts`): a Starter for `pkg add`, and the build templates for a public CLI.

## Checks

A new check is its own command, the `check` of its group, and is added to `doctor`, which labels it with the group's name (`Check.named`).

- **A check that finds nothing says what holds**, as `[pass]` lines (`commands/internal/passed.ts`), so a healthy `doctor` run shows each check ran. `Draft.outputText` alone prints nothing for an empty Result.
- **The compiler runs in one place** (`repo/CompilerRun.ts`), for `jsdoc check` (`repo/Examples.ts`) and `dts check` (`repo/Declarations.ts`): it writes the check's config to a temporary folder, reads the errors, and tells a compiler that failed from one that found errors. A check that can tell more than that no error was named, as `dts check` can, says how with `failed`. `CompilerRun.asFinding` reports an error the same way for both, and each check gives its fix.
- **`dts check`** runs the compiler that built the declarations, once over every public Library, with options of its own: it stands in for a strict consumer, so no Repo sets them. It writes its config to the system's temp folder, where no other tool reads it, and leaves out errors in a dependency's declarations, which nothing in the Repo can fix. A syntax error in one stops the compiler from checking any types, so each run includes a file with a known type error (`CANARY`): when it isn't reported, the check fails.
- **`pkg check`** runs its rules over every package, two over the workspace file, the `peers` catalog and the `vite` override, and one over how the packages depend on each other, cycles. That one runs last, so it sees what the fixes leave.
