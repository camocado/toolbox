/**
 * A public package's Usage docs: its own `ai-docs/`, beside its
 * `package.json`, which ships with it, and the folder of the root `ai-docs/`
 * that links to them. They are written by hand, so `pkg check` only reports a
 * public package with none. `pkg add` and `pkg make-public` write a stub
 * router and link it from the root's `ai-docs/`, where what is already there
 * only gains lines, as an area's router does in `areas.ts`.
 */
import * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Draft from "@camocado/clikit/Draft";
import * as Findings from "@camocado/clikit/Findings";
import * as AiDocs from "./aiDocs.ts";
import * as BuildConfig from "./buildConfig.ts";
import * as Clean from "./clean.ts";
import * as Fragments from "./fragments.ts";
import * as Markdown from "./markdown.ts";
import * as Packages from "./packages.ts";

const { ROUTER } = AiDocs;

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
 * Whether the router at `file`, absolute, whose text is `text`, links to the
 * folder `folder`, absolute, or to its router, however the link is written.
 */
const linksTo = (options: {
  readonly path: Path.Path;
  readonly file: string;
  readonly text: string;
  readonly folder: string;
}) => {
  const { path, file, text, folder } = options;
  const targets = [folder, path.join(folder, ROUTER)];
  return Markdown.pointersIn(text)
    .links.flatMap(AiDocs.pathOf)
    .some((to) => targets.includes(path.resolve(path.dirname(file), to)));
};

/**
 * A router's `text` with `line`. It goes after the last line that links to a
 * folder's router, as a list item, or else at the end: in the list that ends
 * the file, if one does.
 */
const withLine = (options: { readonly text: string; readonly line: string }) => {
  const { text, line } = options;
  const lines = text.trimEnd().split("\n");
  const after = Array.findLastIndex(
    lines,
    (one) => one.startsWith("- [") && one.includes(`/${ROUTER})`),
  );
  return Option.match(after, {
    onNone: () =>
      `${lines.join("\n")}\n${lines.at(-1)?.startsWith("- ") === true ? "" : "\n"}${line}\n`,
    onSome: (at) => `${lines.toSpliced(at + 1, 0, line).join("\n")}\n`,
  });
};

/**
 * Holds in the Draft the router at `file` with `line`, unless it already links
 * to `folder`: its own text when it exists, and `whenMissing` when it doesn't.
 */
const linkFrom = Effect.fnUntraced(function* (options: {
  readonly file: string;
  readonly whenMissing: string;
  /** What the line leads to, absolute: a folder, linked by itself or by its router. */
  readonly folder: string;
  readonly line: string;
}) {
  const { file, whenMissing, folder, line } = options;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const exists = yield* draft.exists(file);
  const text = exists ? yield* draft.readFileString(file) : whenMissing;
  if (!linksTo({ path, file, text, folder })) {
    yield* draft.writeFileString(file, withLine({ text, line }));
  } else if (!exists) {
    yield* draft.writeFileString(file, text);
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
  yield* linkFrom({
    file: path.join(folder, ROUTER),
    whenMissing: `# ${unscoped}\n\n\`${fromRoot}\`, the Public package \`${packageName}\`.\n`,
    folder: path.dirname(router),
    line: `- [Usage docs](${usage}): its own, in the package, which ship with it, for agents using it in another Repo. Open before changing what it promises, and keep them in step.`,
  });
  yield* linkFrom({
    file: path.join(docs, ROUTER),
    whenMissing: "# AI Docs\n",
    folder,
    line: `- [${unscoped}/](./${unscoped}/${ROUTER}): \`${packageName}\`. Open before working on it.`,
  });
});
