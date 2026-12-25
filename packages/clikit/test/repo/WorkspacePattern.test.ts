import { describe, expect, it } from "@effect/vitest";
import * as Option from "effect/Option";
import * as WorkspacePattern from "@camocado/clikit/repo/WorkspacePattern";

describe("WorkspacePattern", () => {
  it.each([
    { pattern: "tools", folder: "tools", matches: true },
    { pattern: "tools", folder: "tools/cli", matches: false },
    { pattern: "libs/*", folder: "libs/core", matches: true },
    { pattern: "libs/*", folder: "libs/ui/button", matches: false },
    { pattern: "libs/**", folder: "libs/ui/button", matches: true },
    { pattern: "plugins/*/packages/*", folder: "plugins/a/packages/b", matches: true },
    { pattern: "plugins/*/packages/*", folder: "plugins/a/b", matches: false },
    { pattern: "./libs/*", folder: "libs/core", matches: true },
    { pattern: "libs/*/", folder: "libs/core", matches: true },
    // It lists none, neither what it names nor the rest.
    { pattern: "!libs/old", folder: "libs/old", matches: false },
    { pattern: "!libs/old", folder: "libs/core", matches: false },
    { pattern: "!libs/*", folder: "!libs/old", matches: false },
  ])("says $pattern matches $folder: $matches", ({ pattern, folder, matches }) => {
    expect(WorkspacePattern.matches({ pattern, folder })).toBe(matches);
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
    { patterns: ["libs/*"], folders: ["libs"] },
    { patterns: ["libs/ui/**"], folders: ["libs/ui"] },
    { patterns: ["./libs/**/*/"], folders: ["libs"] },
    { patterns: ["*"], folders: ["."] },
    // No one folder, or not whatever the package's name.
    { patterns: ["tools", "plugins/*/packages/*", "libs/ui-*", "{apps,libs}/*"], folders: [] },
    { patterns: ["!libs/*"], folders: [] },
    { patterns: ["libs/*", "apps/*", "libs/**"], folders: ["libs", "apps"] },
  ])("puts a new package for $patterns in $folders", ({ patterns, folders }) => {
    expect(WorkspacePattern.newPackageFolders(patterns)).toEqual(folders);
  });
});
