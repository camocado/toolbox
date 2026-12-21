import { expect, it } from "@effect/vitest";
import plugin, { recommended } from "@camocado/oxlint";

it("recommended loads this package under the plugin's own name", () => {
  expect(plugin.meta?.name).toBe("camocado");
  expect(recommended.jsPlugins).toEqual([{ name: "camocado", specifier: "@camocado/oxlint" }]);
});

it("recommended turns on no built-in plugin, so extending it never changes which a Repo has on", () => {
  expect(recommended.plugins).toEqual([]);
});
