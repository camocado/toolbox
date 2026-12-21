/* oxlint-disable camocado/no-internal-imports -- It gives a test's Repo its settings, of repokit's own Settings type. */
import * as Settings from "#src/internal/repo/settings";

/** The settings of a test's Repo, unless the test is about other ones. */
export const SETTINGS = Settings.Settings.make({
  privateScope: Settings.Scope.make("@repo"),
  publicScope: Settings.Scope.make("@acme"),
  tsCompiler: "tsrs",
  effectTsGo: true,
});
