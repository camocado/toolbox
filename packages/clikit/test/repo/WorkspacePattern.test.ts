import { describe, expect, it } from "@effect/vitest";
import * as Option from "effect/Option";
import * as WorkspacePattern from "@camocado/clikit/repo/WorkspacePattern";

describe("WorkspacePattern", () => {
  it.each([
    { pattern: "tools", relative: "tools", matches: true },
    { pattern: "tools", relative: "tools/cli", matches: false },
    { pattern: "libs/*", relative: "libs/core", matches: true },
    { pattern: "libs/*", relative: "libs/ui/button", matches: false },
    { pattern: "libs/**", relative: "libs/ui/button", matches: true },
    { pattern: "plugins/*/packages/*", relative: "plugins/a/packages/b", matches: true },
    { pattern: "plugins/*/packages/*", relative: "plugins/a/b", matches: false },
    { pattern: "./libs/*", relative: "libs/core", matches: true },
    { pattern: "libs/*/", relative: "libs/core", matches: true },
    // It lists none, neither what it names nor the rest.
    { pattern: "!libs/old", relative: "libs/old", matches: false },
    { pattern: "!libs/old", relative: "libs/core", matches: false },
    { pattern: "!libs/*", relative: "!libs/old", matches: false },
  ])("says $pattern matches $relative: $matches", ({ pattern, relative, matches }) => {
    expect(WorkspacePattern.matches({ pattern, dir: { relative } })).toBe(matches);
  });

  it.each([
    { pattern: "libs/*", trimmed: "libs/*" },
    { pattern: "./libs/*/", trimmed: "libs/*" },
    { pattern: "!./libs/old/", trimmed: "!libs/old" },
    // The root, however it is written.
    { pattern: ".", trimmed: "." },
    { pattern: "./", trimmed: "." },
  ])("gives $pattern as $trimmed, without what is written around it", ({ pattern, trimmed }) => {
    expect(WorkspacePattern.trimmed(pattern)).toBe(trimmed);
  });

  it.each([
    { pattern: "!libs/old", excluded: "libs/old" },
    { pattern: "!./libs/*/", excluded: "libs/*" },
    { pattern: "libs/*", excluded: null },
  ])("says $pattern excludes $excluded", ({ pattern, excluded }) => {
    expect(Option.getOrNull(WorkspacePattern.excluded(pattern))).toBe(excluded);
  });

  it.each([
    { patterns: ["libs/*"], dirs: ["libs"] },
    { patterns: ["libs/ui/**"], dirs: ["libs/ui"] },
    { patterns: ["./libs/**/*/"], dirs: ["libs"] },
    { patterns: ["*"], dirs: ["."] },
    // No one folder, or not whatever the package's name.
    { patterns: ["tools", "plugins/*/packages/*", "libs/ui-*", "{apps,libs}/*"], dirs: [] },
    { patterns: ["!libs/*"], dirs: [] },
    { patterns: ["libs/*", "apps/*", "libs/**"], dirs: ["libs", "apps"] },
  ])("puts a new package for $patterns in $dirs", ({ patterns, dirs }) => {
    expect(WorkspacePattern.newPackageDirs(patterns)).toEqual(dirs);
  });
});
