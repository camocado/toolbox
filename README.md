# toolbox

A Repo of TypeScript packages on Effect 4, Vite+ and TypeScript 7, managed with pnpm, and the CLIs and lint rules that keep it in order. I built it for my own Repos. Use it if you like how they're laid out, and expect its APIs to change until the packages' first Release.

## Packages

| Package | What it is |
| --- | --- |
| [`@camocado/repokit`](./packages/repokit) | `rk`, the CLI that manages a Repo: its settings, packages, Repo dependencies, JSDoc examples and AI docs |
| [`@camocado/clikit`](./packages/clikit) | CliKit, what a CLI on `effect/cli` is built on: how a run prints, prompts, changes files and fails |
| [`@camocado/oxlint`](./packages/oxlint) | oxlint rules that keep packages apart and hold Effect code to the form Effect's own modules use |
| [`@repo/release-check`](./packages/release-check) | Private. Installs the Public packages from their tarballs and runs them as another Repo would |

## Setting up

You need [Vite+](https://viteplus.dev). It installs the Node version in `.node-version` and the pnpm in `package.json`. This Repo installs on an Apple Silicon Mac, and on arm64 or x64 Linux with glibc. CI runs every check on arm64 Linux, and the release check on x64 Linux too. On Windows it runs by hand, as the "Release check (Windows)" workflow.

```sh
vp install
```

## Working in it

| Command | Does |
| --- | --- |
| `vpr build` | Builds every package, in dependency order, then type-checks the public Libraries' declarations |
| `vpr check` | Builds, then formats, lints and typechecks, then runs `rk doctor` |
| `vpr test` | Builds, then runs every test, the release check included |
| `vpr dev` | Builds, then rebuilds each package as it changes |
| `vp exec rk …` | Runs `rk` in this Repo, from any folder in it. `vp exec rk --help` lists its commands |

`rk` runs the bundle in `packages/repokit/dist/`, so run `vpr build` after you change repokit or CliKit.

## For agents

Agents start at [`ai-docs/+router.md`](./ai-docs/+router.md). [`ai-docs/GLOSSARY.md`](./ai-docs/GLOSSARY.md) defines the terms these READMEs use, such as Repo, Library and Draft.

## License

[MIT](./LICENSE)
