import { describe, expect, it } from "@effect/vitest";
import { Predicate, Runtime } from "effect";
import { CliError } from "effect/cli";
import * as RepoError from "#src/internal/repo/repo-error";

/**
 * These errors are the contract for every failure about the Repo:
 * each is a plain `Schema.TaggedError` whose plain message Effect prints.
 */

const errorClasses = Object.entries(RepoError).flatMap(([name, value]) =>
  Predicate.isFunction(value) && value.prototype instanceof Error ? [name] : [],
);

/** One instance of every error. */
const samples: Record<string, Error> = {
  InvalidName: new RepoError.InvalidName({ input: "Bad_Name" }),
  InvalidScope: new RepoError.InvalidScope({ input: "Bad" }),
  EmptyCompilerCommand: new RepoError.EmptyCompilerCommand(),
  UnmanageablePattern: new RepoError.UnmanageablePattern({
    pattern: "lib/*",
    available: ["packages/*"],
  }),
  NoRepoRoot: new RepoError.NoRepoRoot({ marker: "pnpm-workspace.yaml", start: "/tmp" }),
  UnknownTemplate: new RepoError.UnknownTemplate({
    template: "nope",
    available: ["pkg-effect"],
  }),
  UnmanagedFolder: new RepoError.UnmanagedFolder({ folder: "lib", available: ["packages"] }),
  AlreadyExists: new RepoError.AlreadyExists({ dir: "/repo/packages/x" }),
  HasDependents: new RepoError.HasDependents({
    packageName: "@repo/x",
    dependents: [{ path: "/repo/packages/y/package.json", field: "dependencies" }],
  }),
  CompilerFailed: new RepoError.CompilerFailed({ compiler: "tsc", exitCode: 254 }),
  NotSetUp: new RepoError.NotSetUp({ path: "/repo/.rk/settings.json", initCommand: "rk init" }),
  InvalidSettings: new RepoError.InvalidSettings({ path: "/repo/.rk/settings.json", issue: "bad" }),
  RefusedAlreadyPublic: new RepoError.RefusedAlreadyPublic({ dir: "/repo/packages/x" }),
  DependsOnPrivate: new RepoError.DependsOnPrivate({
    dir: "/repo/packages/x",
    dependencies: ["@repo/y"],
  }),
  MissingName: new RepoError.MissingName({ path: "/repo/packages/x/package.json" }),
  InvalidManifest: new RepoError.InvalidManifest({ path: "/repo/package.json", issue: "bad" }),
  FileSystemFailed: new RepoError.FileSystemFailed({
    operation: "read",
    path: "/repo/x",
    cause: new Error("denied"),
  }),
  UnknownPackage: new RepoError.UnknownPackage({
    packageName: "@repo/x",
    where: "packages/*",
    available: ["y (@repo/y)"],
  }),
  SelfDependency: new RepoError.SelfDependency({ packageName: "@repo/x" }),
  NothingToUse: new RepoError.NothingToUse({ packageName: "@repo/web" }),
  PrivateDependency: new RepoError.PrivateDependency({ target: "@acme/x", dependency: "@repo/y" }),
  DependencyCycle: new RepoError.DependencyCycle({ cycle: ["@repo/x", "@repo/y", "@repo/x"] }),
  InstalledFromNpm: new RepoError.InstalledFromNpm({
    target: "@repo/x",
    dependency: "@acme/y",
    specifier: "^1.0.0",
    operation: "add",
  }),
  OutsidePublicScope: new RepoError.OutsidePublicScope({
    given: "@repo",
    scope: "@acme",
    unscoped: "widget",
  }),
};

describe("RepoError", () => {
  it("has a sample of every error class", () => {
    expect(Object.keys(samples).sort()).toEqual([...errorClasses].sort());
  });

  it.each(Object.entries(samples))("%s exits 1", (_name, error) => {
    expect(Runtime.getErrorExitCode(error)).toBe(1);
  });

  it.each(Object.entries(samples))(
    "%s gives its plain message to Effect to print",
    (_name, error) => {
      expect(error.message).not.toBe("");
      expect(error.message).not.toContain("\x1b[");
      expect(CliError.getUserMessage(error)).toBe(error.message);
    },
  );

  it("HasDependents lists every manifest that still lists the package", () => {
    expect(samples["HasDependents"]?.message).toBe(
      "@repo/x is still a dependency. Remove it from these first:\n  /repo/packages/y/package.json (dependencies)",
    );
  });
});
