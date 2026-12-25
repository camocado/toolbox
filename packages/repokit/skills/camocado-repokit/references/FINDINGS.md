# Acting on Findings

A **Check** changes nothing and fails listing every **Finding**: what is wrong at a location, and its fix, one `--fix` makes, one a person has to, or none given when `rk` can't tell. `rk doctor` runs `rk pkg check`, `rk dts check`, `rk jsdoc check`, `rk ai-doc check`, `rk md check` and `rk lint check`, and names the one each Finding came from:

```text
ERROR
  (pkg) [packages/lib/package.json]: exports lead to src/, not to the build in dist/
    exports["."] is "./src/index.ts"; it should be "./dist/index.js"
  (md)  [ai-docs/+router.md]: links to ./gone.md, which doesn't exist
    point it at a file that exists, or remove it
  rk doctor: 2 problems found, 1 fixable with rk doctor --fix
```

Each is `(check) [location]: problem`, with its fix indented under it. The fixable ones come first.

## In order

1. **Run `rk doctor --fix`.** It writes every automatic fix and lists the files it changed. While anything is left it still exits 1, and that list is on stderr, before the error.
2. **Read the diff.** A fix makes a package match its kind and visibility. When one looks wrong, such as `exports` leading to `dist/` in a package you meant to keep private, it is `private`, `bin` or `exports` that is wrong: correct that, and undo the fix.
3. **Fix the rest by hand**, as below.
4. **Run `rk doctor` until it exits 0.** Fixing one Finding can show another.

There is no way to turn a rule off. When a Finding seems wrong for the Repo, tell the person.

## What each package is held to

A **Public package** is published to npm under the Repo's Public scope, `publicScope` in `.rk/settings.json`; a **Private package** has `"private": true` and is named under the Private scope. A **Library** is a package other code imports, through its `exports`. A **CLI** is only run: it has a `bin`, and its `exports` open nothing but `./package.json`. An **App** is a package under `apps/`, deployed and never published.

| Where | Held to |
| --- | --- |
| Under `packages/` | Everything: a name in the scope of its visibility, a folder of the same name without the scope, internal modules out of reach, and for a public one the fields and build its kind needs |
| Under `apps/` | It is private and has no `exports`, nothing depends on it, and its tests can import its modules as `#src/*` |
| Anywhere else | A name no other package has, and no dependency on an App. The root's Repo dependencies, those it declares with the `workspace:` protocol, must also be on packages there are |

**`--fix` writes these again**, so change them by hand only to correct what they follow from, such as `private` or a dependency:

- in any package: the `exports` entries that block `internal/`, and the `#src/*` import;
- in a public one: where `exports` lead, the build and dev scripts, `publishConfig`, `engines`, the `files` entries its kind needs, though it keeps any you add, and the `LICENSE` and `license` the root has;
- in a public Library: its Build references (the entries in its `tsconfig.build.json` for the public Libraries it builds against), and what that file emits;
- in a public CLI: its `bin`, its Stub (`bin/bin.mjs`, which starts its bundle), and its dependencies' field, always `devDependencies`, with `@camocado/clikit` among them.

**The rest is the package's**: which other packages it depends on, its `tsconfig.json`, its README, any docs for agents, and a CLI's `vite.config.ts` once it is there.

## From `pkg`

A problem that isn't here has one fix, the one its Finding gives.

| Problem | Fix |
| --- | --- |
| Has a scope that doesn't match, or none | [Rename the package](#renaming-a-package) to the name given. Change the setting only when the person wants another scope |
| `is named …, but its folder is named …` | One of the two was renamed without the other, so `git log` on the folder often shows which is right. Finish [the rename](#renaming-a-package), or put the old name back |
| `… is a cycle, which stops vp run -r build …` | Once one package in it has a `build` script, `vp run -r build` runs nothing at all. Remove one of its dependencies with `rk dep rm`, or by hand in the root's `package.json`. When both packages need what they share, move it into a package both depend on. Moving an entry to `devDependencies` doesn't help: the build order follows those too, so a package used only in tests counts |
| `shares the name … with …` | Rename all but one. Which keeps the name is the person's to say when others import it |
| `no package in the Repo is named that` | Correct the name to the one suggested, or remove the entry, with `rk dep rm`, or by hand in the root's `package.json`, which `rk dep rm` doesn't change |
| Has a `bin` and exports modules, or has no `exports` | For a package that is only run, make `exports` hold only `./package.json`. For one that is imported too, split it into a Library and a CLI that depends on it |
| `depends on private package …` | Make that package public only when the person wants it published. Otherwise move what is used into the public one, or move the entry to `devDependencies` when only tests use it |
| Depends on an App, or an App has `exports` | Move what is shared into a package under `packages/`, and depend on that |
| A private package has a build config or `publishConfig` | Delete it. If it was meant to be public, run `rk pkg make-public` instead |
| The `peers` catalog, the ranges in `pnpm-workspace.yaml` that Libraries give their consumers, doesn't allow a version | A peer range is a promise to consumers, so ask the person: widen it to keep supporting the older versions, or raise it to drop them |
| `vite isn't overridden with Vite+'s core` | Add the override it gives, at the version of `@voidzero-dev/vite-plus-core` the installed `vite-plus` depends on, and install |

### Renaming a package

`rk` has no command for it. A Public package that is on npm keeps its old name there, and whoever installs it has to change, so ask the person first.

1. **Change the full name everywhere**, such as `@acme/old` to `@acme/new`: in its `package.json`, the packages that depend on it, imports, docs and CI workflows. Search for the old name in every file git doesn't ignore. Leave `pnpm-lock.yaml` and synced skills, which step 3 writes.
2. **Move the folder when the part after the scope changed**, with `git mv packages/old packages/new`. Then change each path that leads to it, such as a link in Markdown or a path in a CI workflow or a config file.
3. **Install**, which links it under its new name, then run `skills sync` when the package ships a skill.
4. **Run `rk pkg check --fix`, then the Repo's formatter.** The first corrects the Build references to its folder, which would stop the build. A name of another length can change how a line is formatted.
5. **Build, then run `rk doctor`, the Repo's own typecheck and lint, and its tests**, until each passes. They find an import, a dependency or a link that was missed. Nothing checks prose or CI workflows, so search for the old name and the old path once more, until neither is found.

A CLI's command is a name of its own when `bin` gives it as a key, so leave it, unless the person wants it changed too. When `bin` is only a path, the command is the package's name without its scope, and changes with it: to keep it, write `bin` as `{ "old": "<path>" }`.

## From `dts`

It reads the `.d.ts` files each public Library's build left in `dist/`, so fix the source, then build before you check again.

- **`has no exported member …`, `likely because … is marked @internal`**: a public declaration names something the build leaves out, so whoever installs the package gets an error, or `any`. When callers need the type, move it to a public module and drop `@internal`. Otherwise change the parameter, return type or export that names it; a function's body may go on using it. If it isn't marked `@internal`, `dist/` is out of date: build.
- **`the compiler checks nothing until this is fixed`**: a syntax error, often in a dependency's own `.d.ts`, hides everything else. Update or replace that dependency.
- **Any other compiler error**: the location is in the built file. Fix the declaration in `src/` it was built from, often by writing out a type the compiler inferred.
- **`has no declarations in dist/ to check`**: build the package.
- **A tool `isn't in node_modules/.bin`**: as for `jsdoc`, below.

## From `jsdoc`

- **A compiler error, with its code**, or a warning effect-tsgo fails on: the location is the line of the example in the doc comment. Fix the example, or the code when the example was right.
- **An example that can't find its own package's module**: build, then check again.
- **An example that isn't meant to compile**: open its fence with `ts skip-check` in place of `ts`. Keep that for a fragment, never for an example that broke.
- **A tool `isn't in node_modules/.bin`**: install first. When it is still missing, add the package named to the root, or change the setting if the Repo no longer uses that compiler.

## From `ai-doc`

A folder of AI docs, the Markdown files that tell agents about the Repo, has a Router, `+router.md`, which says what is in the folder and when to open each. Its Router block is the part between `<!-- router -->` and `<!-- /router -->`, and holds its entries and nothing else.

- **`has no link to …`**: add an entry to the Router block, `- [name](link): what it holds and when to open it`. Read the file first, and say when an agent needs it. A `.ts` file needs no entry.
- **`isn't an entry`**: move prose, headings and nested lists out of the block. Each entry is one line.
- **`has no router block`**: put the list that is there between `<!-- router -->` and `<!-- /router -->`. Until then, `rk` refuses any command that would add an entry to that Router.
- **`names the skill [[…]], which doesn't exist`**: a skill is a folder in `.agents/skills/` or `.claude/skills/`. Correct the name, or remove it.

## From `md`

- **`doesn't exist`**: find where the file went, and link to it there. Remove the link only when the file is gone for good. A path that goes through a file, such as `./README.md/part`, was never there: correct it, with `#` before a heading.
- **`outside the package`**, or **`which the package doesn't ship`**: the file ships in a Public package, and the link would break once it is installed. Link to a file that ships, add the file to `files` when consumers need it, or use a full URL.
- **`starts from the repo's root`**: the link starts with `/`, which leads nowhere once the package is installed. Write it from the file's own folder, such as `../src/a.ts`, or use a full URL.
- **`outside the repo`**: use a full URL, or remove it.

## From `lint`

It reads the comments in source files that turn lint rules off, and runs no linter: run the Repo's own lint after a fix, to see what the comment was hiding.

- **`names no rule, so it turns off every one`**: remove the comment and lint the file. Fix what is reported. For what has to stay, turn off that one rule, where it is reported, with the reason after `--`: `// oxlint-disable-next-line <rule> -- <reason>`. A reason alone doesn't settle it: the comment would also cover code added later.
- **`turns off camocado/disable-reasons`**: remove that name, then give each comment lint reports its reason.
- **In a generated file**: have the generator leave the comment out, and list the file in the lint config's `ignorePatterns`. `rk` doesn't read that config, so listing it isn't enough.
- **`vite-plus … isn't installed, or is too old`**: install first. When it is still reported, add `vite-plus` to the root's `devDependencies`, or update it. Nothing was checked until then.
