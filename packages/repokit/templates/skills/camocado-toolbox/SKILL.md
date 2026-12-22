---
name: camocado-toolbox
description: "Where the docs of @camocado/clikit (CliKit), @camocado/repokit (the rk CLI) and @camocado/oxlint are. Use before writing code against any of them, running rk, or fixing what rk or a camocado/ lint rule reports."
---

# camocado toolbox

Each `@camocado/*` package ships its own docs, for the version installed. Before you use one, read its router, then the files the router says your task needs:

- **CliKit**, for code that imports `@camocado/clikit`: `node_modules/@camocado/clikit/ai-docs/+router.md`
- **repokit**, before running `rk`: `node_modules/@camocado/repokit/ai-docs/+router.md`
- **The oxlint package**, for a `camocado/` rule or the lint config: `node_modules/@camocado/oxlint/ai-docs/+router.md`

`node_modules` is the one beside the `package.json` that lists the package: the root's, or that of the package you are working in.

`rk` writes this file, and `rk skill check --fix` puts it back as `rk` has it, so keep notes of your own elsewhere.
