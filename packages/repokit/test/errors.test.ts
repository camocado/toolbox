import { expect, it } from "@effect/vitest";
import type { CliError } from "effect/cli";
import * as RepoError from "#src/internal/repo/repo-error";

/** Every error class `RepoError` exports, by name, as an instance. */
type Errors = {
  [
    Name in keyof typeof RepoError as (typeof RepoError)[Name] extends abstract new (
      ...args: never
    ) => Error
      ? Name
      : never
  ]: (typeof RepoError)[Name] extends abstract new (...args: never) => infer E ? E : never;
};
/**
 * The errors that don't set `userMessage`. Effect declares it optional on every
 * `Error`, so having the key isn't enough: it must always be a string.
 */
type Unprinted = {
  [Name in keyof Errors]: Errors[Name] extends { readonly [Key in CliError.userMessage]: string }
    ? never
    : Name;
}[keyof Errors];

/**
 * Type-level: every error gives a `userMessage`, so Effect prints it as one
 * meant for people. An error without it fails `vpr check` here, by name. The
 * second line fails if `Errors` ever stops finding the classes.
 */
export const unprinted: [Unprinted] extends [never] ? "none" : Unprinted = "none";
export const found: "HasDependents" extends keyof Errors ? true : false = true;

it("HasDependents lists every manifest that still lists the package", () => {
  const error = RepoError.HasDependents.make({
    packageName: "@repo/x",
    dependents: [
      { path: "/repo/packages/y/package.json", field: "dependencies" },
      { path: "/repo/packages/z/package.json", field: "devDependencies" },
    ],
  });
  expect(error.message).toBe(
    "@repo/x is still a dependency. Remove it from these first:\n  /repo/packages/y/package.json (dependencies)\n  /repo/packages/z/package.json (devDependencies)",
  );
});
