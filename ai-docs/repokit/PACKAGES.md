# Packages

What `pkg check` holds a package to depends on where it is and what kind it is. Every planner ends with the same rules ([PLANNERS.md](./PLANNERS.md)), so a command leaves nothing for a check to fix.

## Where a package is

- **Managed packages** are those under `packages/`, at any depth. They come from the list pnpm gives, not a glob of rk's, so a group folder such as `packages/tooling/` needs its own Workspace pattern, which is the operator's to add. `pkg add` picks a folder only from a pattern whose wildcards are all at its end.
- **Apps** are under `apps/`. rk checks that one is `private: true`, has no `exports`, and that nothing depends on it; `--fix` resolves none of these. It creates and removes no app.
- **Anything else** is held only to a name of its own and to depending on no app. What only reads the Repo, such as `jsdoc check` and `ai-doc check`, covers every package.

## Kinds

`Packages.kindOf` tells them apart.

- **A public CLI** has a `bin` and only `./package.json` in its `exports`, and builds with Vite+ Pack into one bundle, run by the stub `bin/bin.mjs` from `templates/build/`. Its Pack options are CliKit's `Pack.cli`, so `pkg check` requires `@camocado/clikit` among its dependencies. Its Vite config is its own once written: rk writes `vite.config.ts` only when there is none under any name Vite reads. A config without `pack: Pack.cli` fails `vp pack` with no input files, so rk doesn't check for it. The build writes `THIRD_PARTY_NOTICES.md`, since Rolldown writes only the legal comments inline.
- **A private CLI** runs from its source: its `bin` leads to `src/bin.ts`, which Node runs as TypeScript, with no build, stub or Vite config ([ADR-0002](../_adrs/0002-public-packages-ship-what-they-run.md)).
- **A public Library** builds with the Repo's `tsCompiler`, per module. Its build clears `dist/` and compiles in one shell command, so Vite+ caches them together. During `vpr dev` a deleted module can still be imported until the next full build.
- **Either public kind ships its Usage docs** (`Fragments.usageDocsFrom`): its build first replaces `ai-docs/` in the package with a copy of `ai-docs/<dir>/usage/` from the root, inside the build's one shell command, and `files` lists `ai-docs/`. A CLI's build is a shell group too, though Pack alone needs none: split at `&&`, Vite+ would cache the removal on its own, and a hit that skipped it would leave `cp -R` copying into the old folder. The copy fails when there is no `usage/`, so no build ships without Usage docs; until `make-public` writes one, a new Public package's first build fails. `rm` and `cp` run where `rm -rf ./dist` already did: under `/bin/sh`, or `cmd.exe` with Git's tools on `PATH`, as on the Windows runner.

## Rules a person resolves

`--fix` leaves each of these to a person, since the choice is theirs:

- **Scopes**: a public package outside the public scope, or a private one outside the private scope, is reported with its new name. `--fix` renames nothing.
- **A shared name**: pnpm installs two packages of one name without a warning and links only one, and rk's own lookups by name may not agree on which, so a rule about a dependency on that name can miss. Each package that has it is reported.
- **The `peers` catalog**: pnpm says nothing when a `peers` range doesn't allow the version another catalog installs. Widening a range and raising it mean different things, so `--fix` changes no catalog (`Catalogs.checkPeers`).
- **The `vite@*` override**: without it pnpm gives `@effect/vitest` a vitest of its own, apart from the one `vp test` runs, and every `layer(…)` test fails reading `config` of undefined. Which version to pin is a person's (`ViteOverride.check`).

## A new package

- **`pkg add` has no default kind or visibility**, so a package is made public, or not, on purpose.
- **Only its Starter is copied** (`templates/starters/<kind>/`). Its config is generated (`internal/repo/newPackage.ts`), so each field `pkg check` holds a package to has one copy: the rule's. Its dependencies and `tsconfig.json` are written once and are then the package's.
- **The Starter's own `package.json` and `tsconfig.json` are never copied.** They only let an editor, `vpr check` and `vpr test` resolve its imports where it sits.
- **A Library lists `effect` as a peer at `catalog:peers` even when private**, and a CLI lists everything in `devDependencies`, so making either public moves no dependency.
- **The Repo must already have** `tsconfig.base.json`, `effect`, `@effect/vitest` and `@effect/platform-node` in the `effect` catalog, `effect` in `peers` for a Library, and `@types/node` in `tooling`. rk adds none of these.
- **Running a CLI by name** needs the root to list it, since pnpm links a bin only for a package something depends on: `pkg add` asks, with `--link` and `--no-link`, and `pkg rm` takes the entry out. A shell function or direnv would drop the `vp exec`, but both are a person's own setup, so rk writes neither.
