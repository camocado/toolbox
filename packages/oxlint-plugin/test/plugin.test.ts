import { expect, it } from "@effect/vitest";
import plugin, { recommended } from "@camocado/oxlint";

it("recommended loads this package under the plugin's own name, and no built-in plugin", () => {
  expect(plugin.meta?.name).toBe("camocado");
  expect(recommended.jsPlugins).toEqual([{ name: "camocado", specifier: "@camocado/oxlint" }]);
  // An empty list, so extending it never changes which built-in plugins a Repo has on.
  expect(recommended.plugins).toEqual([]);
});
