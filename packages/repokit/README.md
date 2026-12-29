# @camocado/repokit

`rk`, the CLI that manages a Repo: TypeScript packages in one repository, installed with pnpm and run by Vite+. It creates packages and makes them public, keeps their `package.json` and `tsconfig.json` set up for how each is built, manages which packages depend on each other, typechecks the `.d.ts` files public Libraries ship and the examples in JSDoc comments, and checks the AI docs, the links in every Markdown file and the comments that turn lint rules off. `rk doctor` runs every check, so CI can fail on what it finds.

`rk` works with one layout, so a Repo laid out another way has to move its folders first:

- Packages are under `packages/`, at any depth. Apps are under `apps/`.
- AI docs are in `ai-docs/` and `work/`.

## What a Repo needs

| Needs | Tested with | For |
| --- | --- | --- |
| Node 26.14 or later | 26.15 | Running `rk` |
| git, with the Repo a git repository | | `rk ai-doc check`, `rk md check` and `rk lint check`, which read the files git doesn't ignore, and `rk pkg make-public`, which renames only in those |
| pnpm, with the folders of the Repo's packages listed in `pnpm-workspace.yaml`, such as `packages/*` | 12.18 | Finding and installing packages |
| `vite-plus` in the root `package.json`, and its `vp` on the `PATH` when `rk` is installed globally | 1.11 | Listing packages, installing, formatting and running the compiler, the scripts `rk` writes, and the parser `rk lint check` reads source files with |
| `tsrs` or `typescript` in the root `package.json` | `tsrs` 7.1 | `rk dts check`, `rk jsdoc check` and building public Libraries |
| `@effect/tsgo` in the root `package.json`, optional | 0.79 | Adding Effect's diagnostics to `rk jsdoc check` |

Older versions than those tested may work, but aren't tried.

`rk pkg add` also needs the following. `rk` doesn't add any of them:

| Needs | Where |
| --- | --- |
| A `tsconfig.base.json` for each package to extend | The root |
| `effect`, `@effect/vitest` and `@effect/platform-node`, tested with 4.2 | An `effect` catalog |
| `effect`'s range | A `peers` catalog |
| `@types/node` | A `tooling` catalog |
| `vite@*` overridden to `@voidzero-dev/vite-plus-core` | `overrides` in `pnpm-workspace.yaml` |

[This Repo's `pnpm-workspace.yaml`](https://github.com/camocado/toolbox/blob/main/pnpm-workspace.yaml) has all the catalogs and the override.

## Installing it

In the Repo's root:

```sh
pnpm add -D @camocado/repokit
```

The examples below run `rk` by name. Run it with `pnpm exec rk`, or `vp exec rk`.

`rk` is one bundle with nothing to install beside it, so it also runs installed globally, by name from anywhere:

```sh
pnpm add -g @camocado/repokit
```

Keep it in the Repo's devDependencies too: CI runs `rk doctor` at the version the lockfile pins, and `.rk/settings.json` finds its schema in the Repo's `node_modules`.

## Setting up

```sh
rk init --private-scope @acme --public-scope @acme-public
```

`rk init` writes `.rk/settings.json`, which every other command needs: the Private scope your private packages are named under, the Public scope your Public packages publish under, and the compiler it found in the root `package.json`. Commit the file. Without the flags, `rk init` asks. `rk config` changes the settings later.

## Commands

| Command | Does |
| --- | --- |
| `rk pkg add @acme/widget --kind library --visibility private` | Creates a package, a Library or a CLI, with its config, a README to fill in, and a Starter's source and tests |
| `rk dep add @acme/widget @acme/core` | Has one package depend on another |
| `rk pkg make-public @acme/core --dry-run` | Shows what making a package publishable to npm would change. Without `--dry-run` it does it, renaming the package into the Public scope as `@acme-public/core` in every text file git doesn't ignore, but for `pnpm-lock.yaml` and the skills in `.agents/skills/` and `.claude/skills/` |
| `rk pkg check --fix` | Fixes what can be worked out in every package, and lists what needs a decision |
| `rk dts check` | Lists the errors in the `.d.ts` files your public Libraries ship, such as a public type that names an `@internal` one |
| `rk md check` | Lists the links and images in the Repo's Markdown that lead nowhere. It needs no AI docs |
| `rk ai-doc check` | Lists the skill names and routers in the AI docs that are wrong |
| `rk lint check` | Lists the `oxlint-disable` and `eslint-disable` comments that name no rule, and so turn off every one, or that turn off `camocado/disable-reasons`, with a reason or without |
| `rk doctor` | Runs every check, and fails listing each Finding |

`rk dts check` reads each public Library's build, and its JSDoc examples import it, so build before `rk doctor`.

`rk md check` reports a link in any Markdown a Public package ships, such as its README, to anything the package doesn't ship, which would break once it is installed.

Every command takes `--json`, which prints its Result as one JSON value, and `--no-input`, which never prompts and fails naming the flag to pass instead. `rk --help` lists every command, and `rk <command> --help` gives each one's flags, `--dry-run` among them where it has one, and examples.

## For agents

This package ships a skill for agents, `camocado-repokit`, for the version installed. Link it into your Repo with the skills CLI, from the root:

```sh
npx skills sync -y
```

`vpx` or `pnpm dlx` runs it as well. In a monorepo where only some packages depend on repokit, add `-r`, so it looks in each package's dependencies too.

The skill is a link into `node_modules`, so it changes with the package when you upgrade, with no new sync. A fresh clone has no links until the sync runs, so to have every clone get them, run it from the `prepare` script of the root `package.json`, in one of two ways.

With `npx`, and nothing more to install:

```json
{
  "scripts": {
    "prepare": "npx skills sync -y --no-frozen-lockfile"
  }
}
```

Or with the skills CLI as a devDependency, `pnpm add -D skills`, so every clone runs the version the lockfile pins:

```json
{
  "scripts": {
    "prepare": "skills sync -y --no-frozen-lockfile"
  }
}
```

In a monorepo where only some packages depend on repokit, add `-r` to either script too: `skills sync -y -r --no-frozen-lockfile`.

The sync writes `skills-lock.json`, with a hash of each skill: commit it. In CI the sync fails when the lock doesn't match the skills installed, as after an upgrade; `--no-frozen-lockfile` lets it update the lock instead.

`rk init` suggests the sync while the skill isn't in `.agents/skills/` or `.claude/skills/`, and leaves running it to you.

## License

MIT
