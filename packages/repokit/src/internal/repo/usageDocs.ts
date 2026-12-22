/**
 * A public package's Usage docs: its own `ai-docs/`, beside its
 * `package.json`, which ships with it, and the folder of the root `ai-docs/`
 * that links to them. They are written by hand, so `pkg check` only reports a
 * public package with none. `pkg add` and `pkg make-public` write a stub
 * router and give it an entry in the root's `ai-docs/`, through `AiDocsRouter`.
 */
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Draft from "@camocado/clikit/Draft";
import * as Findings from "@camocado/clikit/Findings";
import * as AiDocsRouter from "./aiDocsRouter.ts";
import * as BuildConfig from "./buildConfig.ts";
import * as Clean from "./clean.ts";
import * as Fragments from "./fragments.ts";
import * as Manifest from "./manifest.ts";
import * as Packages from "./packages.ts";

/** The router of the Usage docs of the package in `dir`, absolute. */
const routerIn = ({ path, dir }: { readonly path: Path.Path; readonly dir: string }) =>
  path.join(dir, Fragments.USAGE_DOCS, AiDocsRouter.FILE);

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

/** The routers in the root's `ai-docs/` that lead to the Usage docs of `packageName`, absolute. */
const linkingRouters = (options: {
  readonly path: Path.Path;
  readonly root: string;
  readonly packageName: string;
}) => {
  const { path, root, packageName } = options;
  const docs = path.join(root, Clean.AI_DOCS_FOLDER);
  const folder = path.join(docs, Packages.splitName(packageName).unscoped);
  return {
    docs,
    folder,
    routers: [path.join(folder, AiDocsRouter.FILE), path.join(docs, AiDocsRouter.FILE)],
  };
};

/**
 * Fails with `RepoError.RouterUnreadable` when a router `plan` would add an
 * entry to has no block it can read, for a planner to run before it holds
 * anything.
 *
 * @internal
 */
export const ensureRouters = Effect.fn("UsageDocs.ensureRouters")(function* (options: {
  /** The Repo's root, absolute. */
  readonly root: string;
  /** The package's `package.json` name, as it is published. */
  readonly packageName: string;
}) {
  const path = yield* Path.Path;
  for (const router of linkingRouters({ path, ...options }).routers) {
    yield* AiDocsRouter.ensureReadable(router);
  }
});

/**
 * Holds in the Draft the removal of the folder of the package `packageName`,
 * in `dir`, in the root's `ai-docs/`, which is about working on it, and its
 * entry in `ai-docs/+router.md`: once the package is gone, neither leads
 * anywhere, and git keeps what they said. The folder is the package's only
 * when its router links into `dir`, as every one rk writes does: one named
 * the same for another package, or written by hand, is left alone, and so is
 * `ai-docs/+router.md`. Fails with `RepoError.RouterUnreadable` before it
 * holds anything when that router has no block it can read.
 *
 * @internal
 */
export const planRemove = Effect.fn("UsageDocs.planRemove")(function* (options: {
  /** The Repo's root, absolute. */
  readonly root: string;
  /** The package's folder, absolute. */
  readonly dir: string;
  /** The package's `package.json` name. */
  readonly packageName: string;
}) {
  const { root, dir, packageName } = options;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const { docs, folder } = linkingRouters({ path, root, packageName });
  const own = yield* AiDocsRouter.linksInto({
    file: path.join(folder, AiDocsRouter.FILE),
    folder: dir,
  });
  if (!own) {
    return;
  }
  const file = path.join(docs, AiDocsRouter.FILE);
  yield* AiDocsRouter.ensureReadable(file);
  yield* draft.remove(folder);
  yield* AiDocsRouter.removeEntry({ file, folder });
});

/**
 * Holds in the Draft a stub router for the Usage docs of `packageName`, in
 * `dir`, unless it has one, and the lines that lead to it from the root's
 * `ai-docs/`: its line in the package's folder there, named for its unscoped
 * name, and that folder's in `ai-docs/+router.md`. Each router is created when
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
  const manifestText = yield* draft.readFileString(path.join(dir, "package.json"));
  const manifest = Manifest.parse(manifestText);
  // What the package says it is for, as npm shows it: none to give when it says nothing.
  const description = manifest.pipe(
    Option.flatMap(({ description }) => Option.fromUndefinedOr(description)),
    Option.filter((text) => text.trim() !== ""),
    Option.toArray,
  );
  const fromManifest =
    description.length === 0 ? "" : "rk wrote this from the package's description. ";
  if (!(yield* draft.exists(router))) {
    yield* AiDocsRouter.create({
      file: router,
      template: {
        title: packageName,
        intro: `The Usage docs of \`${packageName}\`, for an agent using it in another Repo, which reads them from \`node_modules/${packageName}/ai-docs/\`. They ship with the package, so each link leads to a file it ships.`,
        description,
        hint: `${fromManifest}Say what the package does and when an agent should reach for it, then add a file beside this one for each task an agent does with it, and an entry for each.`,
      },
    });
  }

  const { unscoped } = Packages.splitName(packageName);
  const { docs, folder } = linkingRouters({ path, root, packageName });
  const fromRoot = BuildConfig.toPosix({ path, relative: path.relative(root, dir) });
  const usage = BuildConfig.toPosix({ path, relative: path.relative(folder, router) });
  yield* AiDocsRouter.addEntry({
    file: path.join(folder, AiDocsRouter.FILE),
    whenMissing: {
      title: unscoped,
      intro: `\`${fromRoot}\`, the Public package \`${packageName}\`: what working on it in this Repo needs. What an agent using it in another Repo needs is in its Usage docs, which ship with it.`,
      description,
      hint: `${fromManifest}Say what the package is for, how it is built, and what an agent should know before changing it.`,
    },
    folder: path.dirname(router),
    existing: "kept",
    entry: `- [Usage docs](${usage}): its own, in the package, which ship with it, for agents using it in another Repo. Open before changing what it promises, and keep them in step.`,
  });
  yield* AiDocsRouter.addEntry({
    file: path.join(docs, AiDocsRouter.FILE),
    whenMissing: {
      title: "AI Docs",
      intro:
        "What agents know about this Repo and its code, beyond what the code and its doc comments say. Nothing here ships with a package. Start here, and open only what the task needs.",
      description: [],
      hint: "Say what this Repo is for, how it is laid out, and what an agent should know before working in it.",
    },
    folder,
    existing: "kept",
    entry: `- [${unscoped}/](./${unscoped}/${AiDocsRouter.FILE}): \`${packageName}\`. Open before working on it.`,
  });
});
