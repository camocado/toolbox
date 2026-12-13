import { expect, it } from "@effect/vitest";
import * as path from "node:path";
import { retargetExtends } from "#src/internal/repo/build-config";

it("repoints a relative extends at the same file from where the copy lands", () => {
  const tsconfig = `{\n  // keep me\n  "extends": "../../../../tsconfig.base.json"\n}\n`;
  expect(
    retargetExtends(tsconfig, "/repo/packages/cli/templates/lib", "/repo/packages/lib", path),
  ).toBe(`{\n  // keep me\n  "extends": "../../tsconfig.base.json"\n}\n`);
});

it("leaves comments and a package-specifier extends untouched", () => {
  const tsconfig = `{\n  // keep me\n  "extends": "@scope/config/base.json"\n}\n`;
  expect(retargetExtends(tsconfig, "/a/b/c", "/a/b", path)).toBe(tsconfig);
});

it("writes the retargeted extends with / even under Windows paths", () => {
  const tsconfig = `{\n  "extends": "../../../../tsconfig.base.json"\n}\n`;
  const copied = retargetExtends(
    tsconfig,
    "C:\\repo\\packages\\repokit\\templates\\pkg-effect",
    "C:\\repo\\packages\\widget",
    path.win32,
  );
  expect(copied).toBe(`{\n  "extends": "../../tsconfig.base.json"\n}\n`);
});
