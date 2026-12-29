import type { Command } from "./commandsAtRoot.ts";

/**
 * The command that has pnpm run a tool the Repo has installed.
 *
 * @internal
 */
export const pnpmExec = (tool: Command): Command => [
  "pnpm",
  // Else pnpm installs first when a package.json changed since the last install.
  "--config.verify-deps-before-run=false",
  "exec",
  ...tool,
];
