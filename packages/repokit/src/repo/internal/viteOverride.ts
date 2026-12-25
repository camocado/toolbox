/**
 * Holding a Repo whose tests use `@effect/vitest` under Vite+ to the override
 * they need: `vite` as Vite+'s core, for every package.
 *
 * `vite-plus` runs a vitest built on that core. Without the override
 * `@effect/vitest` is given another, built on Vite itself, and a test that
 * shares a layer fails reading `config` of undefined.
 */
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Findings from "@camocado/clikit/Findings";
import * as PackageJson from "@camocado/clikit/repo/PackageJson";
import * as Pnpm from "@camocado/clikit/repo/Pnpm";
import * as Members from "../Members.ts";

/** The package that stands in for Vite. */
const CORE = "@voidzero-dev/vite-plus-core";

/** An override of `vite` for every package that depends on it, at any version. */
const EVERY_VITE: ReadonlyArray<string> = ["vite", "vite@*"];

/**
 * Reports a Repo that lists `@effect/vitest` and `vite-plus` but doesn't
 * override `vite` with Vite+'s core. Which version is a person's to pin, so
 * `--fix` leaves it.
 *
 * **Details**
 *
 * An override that names a catalog, or with `$` the root's own dependency, is
 * followed to what that says.
 *
 * @internal
 */
export const check = Effect.gen(function* () {
  const findings = yield* Findings.Findings;
  const members = yield* Members.Members;
  const all = yield* members.all;
  const lists = (name: string) =>
    all.some(({ manifest }) =>
      PackageJson.dependencies(manifest).some((dependency) => dependency.name === name),
    );
  if (!lists("@effect/vitest") || !lists("vite-plus")) {
    return;
  }
  const { file, entries } = yield* members.overrides;
  const catalogs = yield* members.catalogs;
  const root = all.find(({ kind }) => kind === "root")?.manifest ?? {};
  const isCore = EVERY_VITE.some((key) =>
    Option.fromUndefinedOr(entries[key]).pipe(
      Option.flatMap((specifier) =>
        Pnpm.resolveOverride({ name: "vite", specifier, catalogs, root }),
      ),
      Option.exists((target) => target === `npm:${CORE}` || target.startsWith(`npm:${CORE}@`)),
    ),
  );
  if (!isCore) {
    yield* findings.report({
      location: file,
      problem:
        "vite isn't overridden with Vite+'s core, so @effect/vitest gets a vitest apart from the one vp test runs, and tests that share a layer fail",
      fix: Findings.manual(
        `add "vite@*": "npm:${CORE}@<version>" to overrides, at the version vite-plus depends on, and install`,
      ),
    });
  }
});
