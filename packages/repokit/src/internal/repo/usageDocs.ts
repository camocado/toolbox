/**
 * A public package's Usage docs: its own `ai-docs/`, beside its
 * `package.json`, which ships with it, and the folder of the root `ai-docs/`
 * that links to them. They are written by hand, so `pkg check` only reports a
 * public package with none. `pkg add` and `pkg make-public` write a stub
 * router and give it an entry in the root's `ai-docs/`, through `Routers`.
 */
import * as Effect from "effect/Effect";
import * as Path from "effect/Path";
import * as Draft from "@camocado/clikit/Draft";
import * as Findings from "@camocado/clikit/Findings";
import * as BuildConfig from "./buildConfig.ts";
import * as Clean from "./clean.ts";
import * as Fragments from "./fragments.ts";
import * as Packages from "./packages.ts";
import * as Routers from "./routers.ts";

const { ROUTER } = Routers;

/** The router of the Usage docs of the package in `dir`, absolute. */
const routerIn = ({ path, dir }: { readonly path: Path.Path; readonly dir: string }) =>
  path.join(dir, Fragments.USAGE_DOCS, ROUTER);

/**
 * Reports the public package in `dir` when it has no Usage docs router, which
 * no fix writes: what an agent using the package needs is a person's to say.
 *
 * @internal
 */
export const check = Effect.fnUntraced(function* (dir: string) {
  const draft = yield* Draft.Draft;
  const findings = yield* Findings.Findings;
  const path = yield* Path.Path;
  const router = routerIn({ path, dir });
  if (!(yield* draft.exists(router))) {
    yield* findings.report({
      location: router,
      problem: "a public package has no Usage docs",
      fix: Findings.manual(
        "write them, starting there, for an agent using the package in another Repo",
      ),
    });
  }
});

/**
 * Holds in the Draft a stub router for the Usage docs of `packageName`, in
 * `dir`, unless it has one, and the lines that lead to it from the root's
 * `ai-docs/`: its line in the package's folder there, named for its unscoped
 * name, and that folder's in `ai-docs/ROUTER.md`. Each router is created when
 * it is missing.
 *
 * @internal
 */
export const plan = Effect.fn("UsageDocs.plan")(function* (options: {
  /** The Repo's root, absolute. */
  readonly root: string;
  /** The package's folder, absolute. */
  readonly dir: string;
  /** Its `package.json` name, as it is published. */
  readonly packageName: string;
}) {
  const { root, dir, packageName } = options;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const router = routerIn({ path, dir });
  if (!(yield* draft.exists(router))) {
    yield* draft.writeFileString(
      router,
      `# ${packageName}\n\nThe Usage docs of \`${packageName}\`, for an agent using it in another Repo. They ship with the package, so each link leads to a file in it.\n`,
    );
  }

  const docs = path.join(root, Clean.AI_DOCS_FOLDER);
  const { unscoped } = Packages.splitName(packageName);
  const folder = path.join(docs, unscoped);
  const fromRoot = BuildConfig.toPosix({ path, relative: path.relative(root, dir) });
  const usage = BuildConfig.toPosix({ path, relative: path.relative(folder, router) });
  yield* Routers.addEntry({
    file: path.join(folder, ROUTER),
    whenMissing: `# ${unscoped}\n\n\`${fromRoot}\`, the Public package \`${packageName}\`.\n`,
    folder: path.dirname(router),
    existing: "kept",
    entry: `- [Usage docs](${usage}): its own, in the package, which ship with it, for agents using it in another Repo. Open before changing what it promises, and keep them in step.`,
  });
  yield* Routers.addEntry({
    file: path.join(docs, ROUTER),
    whenMissing: "# AI Docs\n",
    folder,
    existing: "kept",
    entry: `- [${unscoped}/](./${unscoped}/${ROUTER}): \`${packageName}\`. Open before working on it.`,
  });
});
