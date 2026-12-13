import { expect, it } from "@effect/vitest";
import * as path from "node:path";
import { retargeted } from "#src/internal/repo/build-config";

it("repoints a relative extends at the same file from where the copy lands", () => {
  const fromDir = "/repo/packages/cli/templates/lib";
  const from = "../../../../tsconfig.base.json";
  expect(retargeted({ from, fromDir, toDir: "/repo/packages/lib", path })).toBe(
    "../../tsconfig.base.json",
  );
});

it("leaves what is extended by package name untouched", () => {
  const from = "@scope/config/base.json";
  expect(retargeted({ from, fromDir: "/a/b/c", toDir: "/a/b", path })).toBe(from);
});

it("writes / between segments even under Windows paths", () => {
  const retargetedTo = retargeted({
    from: "../../../../tsconfig.base.json",
    fromDir: "C:\\repo\\packages\\repokit\\templates\\pkg-effect",
    toDir: "C:\\repo\\packages\\widget",
    path: path.win32,
  });
  expect(retargetedTo).toBe("../../tsconfig.base.json");
});
