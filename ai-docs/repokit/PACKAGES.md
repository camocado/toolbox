# Packages

What `pkg check` holds a package to depends on where it is and what kind it is. The rules are in `repo/PackageRules.ts`. Every planner ends with the same rules ([PLANNERS.md](./PLANNERS.md)), so a command leaves nothing for a check to fix.

## Where a package is

- **Managed packages** are those under `packages/`, at any depth. They come from the list pnpm gives, not a glob of rk's, so a group folder such as `packages/tooling/` needs a Workspace pattern that reaches it, which is the operator's to add: one of its own, or `packages/**`. `pkg add` offers those of CliKit's `WorkspacePattern.newPackageDirs` that are under `packages/`, so only a pattern that is a plain folder and then `*`, `**` or `**/*` gives one, or two of them in braces, such as `{packages,libs}/*`, one each. `--dir` takes any folder under `packages/` a pattern reaches, offered or not. A name that a pattern such as `!packages/old-*` keeps out is refused, since pnpm would never list the package.
- **Apps** are under `apps/`. rk checks that one is `private: true`, has no `exports`, and that nothing depends on it; `--fix` resolves none of these. It creates and removes no app.
- **Anything else** is held only to a name of its own and to depending on no app. What only reads the Repo, such as `jsdoc check`, `ai-doc check`, `md check` and `lint check`, covers every package. `dts check` covers only the public Libraries under `packages/`, the ones that ship types.

## Kinds

`Packages.kindOf` tells them apart.

- **A public CLI** has a `bin`, and `exports` that open nothing but `./package.json`, and builds with Vite+ Pack into one bundle, run by the stub `bin/bin.mjs` from `templates/build/`. Its Pack options are CliKit's `Pack.cli`, so `pkg check` requires `@camocado/clikit` among its dependencies. Its Vite config is its own once written: rk writes `vite.config.ts` only when there is none under any name Vite reads. A config without `pack: Pack.cli` fails `vp pack` with no input files, so rk doesn't check for it. The build writes `THIRD_PARTY_NOTICES.md`, since Rolldown writes only the legal comments inline.
- **A private CLI** runs from its source: its `bin` leads to `src/bin.ts`, which Node runs as TypeScript, with no build, stub or Vite config ([ADR-0002](../_adrs/0002-public-packages-ship-what-they-run.md)).
- **A public Library** builds with the Repo's `tsCompiler`, per module. Its build clears `dist/` and compiles in one shell command, so Vite+ caches them together. During `vpr dev` a deleted module can still be imported until the next full build. Its tests import it by name, as a consumer does, so they run against `dist/`: `pkg add` says to build before testing it.
- **Docs in a package are its own**: `pkg check` asks for none, neither a Package skill nor an entry in `files`, so a small package needs only its README ([ADR-0010](../_adrs/0010-a-package-ships-its-own-skill.md)). It keeps any entry `files` has beyond those its kind needs.

## Rules a person resolves

`--fix` leaves each of these to a person, since the choice is theirs:

- **Scopes**: a public package outside the public scope, or a private one outside the private scope, is reported with its new name. `--fix` renames nothing.
- **The folder's name**: a managed package is in a folder named as it is, less its scope, as `pkg add` makes it. A rename left half done is what it catches, and rk has no command for a rename: packages are rarely renamed, and a public one can't be without breaking those who install it. The skill's [Renaming a package](../../packages/repokit/skills/camocado-repokit/references/FINDINGS.md) gives the steps by hand.
- **A shared name**: pnpm installs two packages of one name without a warning and links only one, and rk's own lookups by name may not agree on which, so a rule about a dependency on that name can miss. Each package that has it is reported.
- **A cycle**: `vp run -r build` runs nothing when the packages it orders form a cycle in which any has a `build` script; CliKit's `VitePlus.buildOrderFields` says which dependencies it follows, `devDependencies` among them. rk refuses a cycle with no `build` script too, since the first package to gain one would stop every build. `dep add` refuses to close a cycle and `pkg check` reports one (`RepoDependencies.cycleThrough` and `checkCycles`), so two packages can't use each other even in tests only. Build references follow fewer fields, those a package is built against (`BUILD_DEPENDENCY_FIELDS`).
- **The `peers` catalog**: pnpm says nothing when a `peers` range doesn't allow the version another catalog installs. Widening a range and raising it mean different things, so `--fix` changes no catalog (`Catalogs.checkPeers`).
- **The `vite@*` override**: without it pnpm gives `@effect/vitest` a vitest of its own, apart from the one `vp test` runs, and every `layer(…)` test fails reading `config` of undefined. Which version to pin is a person's (`ViteOverride.check`).

## A new package

- **`pkg add` has no default kind or visibility**, so a package is made public, or not, on purpose.
- **Only its Starter is copied** (`templates/starters/<kind>/`). Its config is generated (`repo/internal/newPackage.ts`), so each field `pkg check` holds a package to has one copy: the rule's. Its dependencies and `tsconfig.json` are written once and are then the package's.
- **The Starter's own `package.json` and `tsconfig.json` are never copied.** They only let an editor, `vpr check` and `vpr test` resolve its imports where it sits.
- **Every new package gets a README**, private or public: its name as the heading, and a hint in an HTML comment, which npm doesn't show (`NewPackage.readme`). From then on it is the author's. `make-public` writes none, and only renames the package in one, and `pkg check` reads none; `md check` checks its links, and the release check that each of this Repo's tarballs carries one.
- **A Library lists `effect` as a peer at `catalog:peers` even when private**, and a CLI lists everything in `devDependencies`, so making either public moves no dependency.
- **The Repo must already have** `tsconfig.base.json`, `effect`, `@effect/vitest` and `@effect/platform-node` in the `effect` catalog, `effect` in `peers` for a Library, and `@types/node` in `tooling`. rk adds none of these.
- **`make-public` renames in every text file git keeps** (`repo/internal/rename.ts`), so it means by the Repo's files what the checks do, and leaves build output and local files alone. A `dist/` that is committed is renamed in too, and so are records such as ADRs, since `--dry-run` lists the files and git shows the diff. It leaves only:
  - **What a tool writes**: the root's `pnpm-lock.yaml`, which the install writes, and the skill folders, since a skill copied in from elsewhere would no longer match its hash in `skills-lock.json`. A Package skill, in its package's own `skills/`, is renamed in, so `skills sync` has to run again where one was synced.
  - **A symlink**, which can lead to a file git doesn't keep, and **a file that isn't UTF-8 text**, which writing it back would corrupt.
- **`make-public` refuses before it holds a change** outside a git repository, and for a name with no scope: that can be an ordinary word, so `utils` would be renamed in `src/utils` too.
- **No `pkg` command writes the root's AI docs**: `pkg add` and `pkg rm` leave `ai-docs/` as it is, and `pkg make-public` only renames the package there. What it says about a package is a person's to write, and to delete once the package is gone: `md check` then reports the links left leading nowhere.
- **Running a CLI by name** needs the root to list it, since pnpm links a bin only for a package something depends on: `pkg add` asks, with `--link` and `--no-link`, and `pkg rm` takes the entry out. A shell function or direnv would drop the `vp exec`, but both are a person's own setup, so rk writes neither.
