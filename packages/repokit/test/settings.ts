import * as Settings from "#src/internal/repo/settings";

/** The settings of a test's Repo, unless the test is about other ones. */
export const SETTINGS = Settings.Settings.make({
  privateScope: Settings.Scope.make("@repo"),
  publicScope: Settings.Scope.make("@acme"),
  workspaces: ["apps/*", "packages/*"],
  tsCompilerCommand: ["effect-tsgo", "tsrs"],
  aiDocs: ["ai-docs/*"],
});
