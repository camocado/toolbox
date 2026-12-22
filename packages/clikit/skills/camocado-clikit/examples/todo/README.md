# todo

`todo`, a small CLI on CliKit that keeps a list of tasks in `todo.json`: the example the `camocado-clikit` skill's references point to. Each command is a module in `src/commands/`, the code they share is in `src/internal/`, and `test/` runs the CLI as a person does. It is laid out as a package, but has no `package.json`: a CLI of your own lists `@camocado/clikit`, `effect` and `@effect/platform-node` in its own, and its tests import its modules as `#src/<path>`.

To run it, copy this folder out of `node_modules`, where Node runs no TypeScript, into a Repo that has those three installed. Then, from the copy:

```sh
node src/bin.ts add "Ship it"
node src/bin.ts list --json
node src/bin.ts rm --dry-run
```
