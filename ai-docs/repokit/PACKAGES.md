# Packages

What `pkg check` holds a package to depends on where it is and what kind it is. Every planner ends with the same rules ([PLANNERS.md](./PLANNERS.md)), so a command leaves nothing for a check to fix.

## Where a package is

- **Managed packages** are those under `packages/`, at any depth. They come from the list pnpm gives, not a glob of rk's, so a group folder such as `packages/tooling/` needs its own Workspace pattern, which is the operator's to add. `pkg add` picks a folder only from a pattern whose wildcards are all at its end.
- **Apps** are under `apps/`. rk checks that one is `private: true`, has no `exports`, and that nothing depends on it; `--fix` resolves none of these. It creates and removes no app.
- **Anything else** is held only to a name of its own and to depending on no app. What only reads the Repo, such as `jsdoc check`, `ai-doc check` and `md check`, covers every package.

## Kinds

`Packages.kindOf` tells them apart.

- **A public CLI** has a `bin` and only `./package.json` in its `exports`, and builds with Vite+ Pack into one bundle, run by the stub `bin/bin.mjs` from `templates/build/`. Its Pack options are CliKit's `Pack.cli`, so `pkg check` requires `@camocado/clikit` among its dependencies. Its Vite config is its own once written: rk writes `vite.config.ts` only when there is none under any name Vite reads. A config without `pack: Pack.cli` fails `vp pack` with no input files, so rk doesn't check for it. The build writes `THIRD_PARTY_NOTICES.md`, since Rolldown writes only the legal comments inline.
- **A private CLI** runs from its source: its `bin` leads to `src/bin.ts`, which Node runs as TypeScript, with no build, stub or Vite config ([ADR-0002](../_adrs/0002-public-packages-ship-what-they-run.md)).
- **A public Library** builds with the Repo's `tsCompiler`, per module. Its build clears `dist/` and compiles in one shell command, so Vite+ caches them together. During `vpr dev` a deleted module can still be imported until the next full build. Its tests import it by name, as a consumer does, so they run against `dist/`: `pkg add` says to build before testing it.
- **Either public kind ships its Usage docs** as written, from its own `ai-docs/`: `files` lists `ai-docs/`, and no build step touches them, so what `md check` reads here is what ships ([ADR-0007](../_adrs/0007-every-repo-has-one-layout.md)).

## Rules a person resolves

`--fix` leaves each of these to a person, since the choice is theirs:

- **Scopes**: a public package outside the public scope, or a private one outside the private scope, is reported with its new name. `--fix` renames nothing.
- **A shared name**: pnpm installs two packages of one name without a warning and links only one, and rk's own lookups by name may not agree on which, so a rule about a dependency on that name can miss. Each package that has it is reported.
- **The `peers` catalog**: pnpm says nothing when a `peers` range doesn't allow the version another catalog installs. Widening a range and raising it mean different things, so `--fix` changes no catalog (`Catalogs.checkPeers`).
- **Usage docs**: a public package without `ai-docs/+router.md` is reported (`UsageDocs.check`, in `repo/UsageDocs.ts`). What an agent using the package needs is a person's to write, and a stub written by a fix would pass the check while saying nothing.
- **The `vite@*` override**: without it pnpm gives `@effect/vitest` a vitest of its own, apart from the one `vp test` runs, and every `layer(…)` test fails reading `config` of undefined. Which version to pin is a person's (`ViteOverride.check`).

## A new package

- **`pkg add` has no default kind or visibility**, so a package is made public, or not, on purpose.
- **Only its Starter is copied** (`templates/starters/<kind>/`). Its config is generated (`repo/internal/newPackage.ts`), so each field `pkg check` holds a package to has one copy: the rule's. Its dependencies and `tsconfig.json` are written once and are then the package's.
- **The Starter's own `package.json` and `tsconfig.json` are never copied.** They only let an editor, `vpr check` and `vpr test` resolve its imports where it sits.
- **Every new package gets a README**, private or public: its name as the heading, and a hint in an HTML comment, which npm doesn't show (`NewPackage.readme`). From then on it is the author's. `make-public` writes none and renames nothing in one, and `pkg check` reads none; `md check` checks its links, and the release check that each of this Repo's tarballs carries one.
- **A Library lists `effect` as a peer at `catalog:peers` even when private**, and a CLI lists everything in `devDependencies`, so making either public moves no dependency.
- **The Repo must already have** `tsconfig.base.json`, `effect`, `@effect/vitest` and `@effect/platform-node` in the `effect` catalog, `effect` in `peers` for a Library, and `@types/node` in `tooling`. rk adds none of these.
- **A package made public gets a stub router for its Usage docs**, unless it has one, whether `pkg add --visibility public` or `pkg make-public` makes it so: both go through `publish` in `repo/Plan.ts`. The root's `ai-docs/` gains what leads to it: the package's folder there, named for its unscoped name, with an entry for the Usage docs, and that folder's entry in `ai-docs/+router.md`. Both go through `AiDocsRouter` ([AI-DOCS.md](./AI-DOCS.md#routers)), which keeps an entry already there, however it links. A router that is missing is created, listing what its folder already holds, so `ai-doc check` and `md check` pass after either command, and one there without a block refuses the command before it changes anything. `pkg rm` deletes the package's folder in `ai-docs/` and its entry in `ai-docs/+router.md`, which are about working on a package that is gone (`UsageDocs.planRemove`). The folder is the package's only when its router links into the package, as every one rk writes does: one of the same name for another package, or written by hand, is left alone.
- **Running a CLI by name** needs the root to list it, since pnpm links a bin only for a package something depends on: `pkg add` asks, with `--link` and `--no-link`, and `pkg rm` takes the entry out. A shell function or direnv would drop the `vp exec`, but both are a person's own setup, so rk writes neither.
