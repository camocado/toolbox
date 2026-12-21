import { describe, expect, it } from "@effect/vitest";
import * as Packlist from "@camocado/clikit/repo/Packlist";

describe("Packlist", () => {
  it.each([
    { file: "dist/index.js", includes: true },
    { file: "ai-docs/+router.md", includes: true },
    { file: "ai-docs/deep/A.md", includes: true },
    { file: "src/a.ts", includes: true },
    { file: "src/a.test.ts", includes: false },
    { file: "test/a.test.ts", includes: false },
    { file: "x/ai-docs/A.md", includes: false },
  ])("with files, says $file is packed: $includes", ({ file, includes }) => {
    const packlist = Packlist.fromManifest({
      files: ["./dist", "/ai-docs/", "src/**/*.ts", "!**/*.test.ts"],
    });
    expect(packlist.includes(file)).toBe(includes);
  });

  it.each([
    "package.json",
    "README.md",
    "readme",
    "LICENSE",
    "LICENCE.txt",
    "bin/cli.mjs",
    "lib/main.js",
    "bin/other.mjs",
  ])("with files, still packs %s, which npm packs whatever they list", (file) => {
    const packlist = Packlist.fromManifest({
      files: ["dist"],
      main: "./lib/main.js",
      bin: { cli: "./bin/cli.mjs", other: "bin/other.mjs" },
    });
    expect(packlist.includes(file)).toBe(true);
  });

  it("packs only the README and license in the package's folder", () => {
    const packlist = Packlist.fromManifest({ files: ["dist"] });
    expect(packlist.includes("docs/README.md")).toBe(false);
  });

  it("packs the one file a bin given alone names", () => {
    const packlist = Packlist.fromManifest({ files: ["dist"], bin: "./cli.mjs" });
    expect([packlist.includes("cli.mjs"), packlist.includes("other.mjs")]).toEqual([true, false]);
  });

  it("leaves out a pattern that leaves the package, keeping the others", () => {
    const packlist = Packlist.fromManifest({ files: ["../outside", "dist"] });
    expect([packlist.includes("dist/a.js"), packlist.includes("src/a.ts")]).toEqual([true, false]);
  });

  it("without files, packs every file", () => {
    const packlist = Packlist.fromManifest({ name: "@acme/a" });
    expect(packlist.includes("test/fixtures/a.json")).toBe(true);
  });
});
