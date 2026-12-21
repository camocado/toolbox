/**
 * The rules of `ai-doc check`: what the AI docs point at is there, a package's
 * Usage docs point at nothing it doesn't ship, and each router links to what
 * is beside it. Where the AI docs are is a convention.
 */
import * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as PathFilter from "effect/PathFilter";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Draft from "@camocado/clikit/Draft";
import * as Findings from "@camocado/clikit/Findings";
import * as BuildConfig from "./buildConfig.ts";
import * as Clean from "./clean.ts";
import * as Markdown from "./markdown.ts";
import * as AiDocsRouter from "./aiDocsRouter.ts";
import * as Workspaces from "./workspaces.ts";

const { FILE: ROUTER } = AiDocsRouter;
const { AI_DOCS_FOLDER, AREAS_FOLDER: WORK } = Clean;

/** The folders AI docs are in, from the root: none to check when none is there. */
const FOLDERS = [AI_DOCS_FOLDER, Workspaces.MANAGED, WORK];

/**
 * Where a Repo's AI docs are, from the root: `ai-docs/`, a package's own
 * `ai-docs/`, its Usage docs, at any depth under `packages/`, and in `work/`
 * what every area shares and each area's `_ai-docs/`, but not what agents
 * produce there. Each pattern covers what it matches and everything under it.
 *
 * @internal
 */
export const PATTERNS = [
  `${AI_DOCS_FOLDER}/*`,
  `${Workspaces.MANAGED}/**/${AI_DOCS_FOLDER}/*`,
  `${WORK}/*.md`,
  `${WORK}/_adrs/*`,
  `${WORK}/*/_ai-docs/*`,
];

/** Where a Repo keeps its skills, each in a folder of its name. */
const SKILL_FOLDERS = [".agents/skills", ".claude/skills"];

/**
 * What `check` covered.
 *
 * @internal
 */
export interface Checked {
  /** How many Markdown files it read. */
  readonly checked: number;
}

const isMarkdown = (file: string) => file.endsWith(".md");

const aiDocsFilter = PathFilter.select(
  PATTERNS.map((pattern) => PathFilter.include(pattern, { dot: true, subtree: "inherit" })),
);

/** Whether a file, from the root, is in what `PATTERNS` match or under it. */
const isAiDoc = (file: string) => !PathFilter.excludes(aiDocsFilter, file);

/** A Markdown file being checked. */
interface Doc {
  /** Absolute. */
  readonly location: string;
  /** The folder it is in, absolute. */
  readonly dir: string;
  /**
   * The package it ships in, when it is one's Usage docs: a link to what the
   * package doesn't ship works here, and breaks once it is installed.
   */
  readonly shipsIn: Option.Option<Package>;
  readonly text: string;
  readonly pointers: Markdown.Pointers;
}

/**
 * The package `file`, from the root, ships in: the folder its first
 * `ai-docs/` under `packages/` is in. None for a file elsewhere.
 */
const packageOf = (file: string): Option.Option<string> => {
  const [first, ...rest] = file.split("/");
  return Array.findFirstIndex(rest, (one) => one === AI_DOCS_FOLDER).pipe(
    Option.filter((at) => first === Workspaces.MANAGED && at > 0),
    Option.map((at) => [first, ...rest.slice(0, at)].join("/")),
  );
};

/** A package whose Usage docs are checked. */
interface Package {
  /** Its folder, absolute. */
  readonly dir: string;
  /** Whether it ships `target`, absolute, under its folder: a folder ships when a file in it does. */
  readonly ships: (target: string) => boolean;
}

/** What npm packs from a package's folder, whatever its `files` field says. */
const ALWAYS_SHIPPED = /^(?:package\.json|readme(?:\.[^/]*)?|licen[cs]e(?:\.[^/]*)?)$/i;

/** As much of a manifest as says what its package ships. */
const ShippedFiles = Schema.fromJsonString(
  Schema.Struct({ files: Schema.String.pipe(Schema.Array, Schema.optional) }),
);

/**
 * The filter a `files` field gives, from the package's folder, which keeps
 * what it lists and everything in a folder it lists. A pattern that leaves the
 * folder, which npm can't follow either, is left out.
 */
const filesFilter = (files: ReadonlyArray<string>) =>
  PathFilter.select(
    files.flatMap((written) => {
      const negated = written.startsWith("!");
      const pattern = (negated ? written.slice(1) : written)
        .replace(/^\.\//, "")
        .replace(/\/+$/, "");
      const rule = Result.try(() =>
        negated
          ? PathFilter.exclude(pattern, { subtree: "inherit" })
          : PathFilter.include(pattern, { subtree: "inherit", dot: true }),
      );
      return Result.isSuccess(rule) ? [rule.success] : [];
    }),
  );

/**
 * The package in `dir`, from the root, by its manifest's `files`; one with
 * none, or a manifest that can't be read, ships every file. `files` is every
 * file that counts, from the root.
 */
const packageAt = Effect.fnUntraced(function* (options: {
  readonly root: string;
  readonly dir: string;
  readonly files: ReadonlyArray<string>;
}) {
  const { root, dir, files } = options;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const manifest = path.join(root, dir, "package.json");
  const text = (yield* draft.exists(manifest))
    ? yield* Effect.asSome(draft.readFileString(manifest))
    : Option.none();
  const listed = text.pipe(
    Option.flatMap(Schema.decodeOption(ShippedFiles)),
    Option.flatMap(({ files }) => Option.fromUndefinedOr(files)),
  );
  const own = (file: string) => file.slice(dir.length + 1);
  const fileShips = Option.match(listed, {
    onNone: () => () => true,
    onSome: (patterns) => {
      const filter = filesFilter(patterns);
      return (file: string) =>
        ALWAYS_SHIPPED.test(own(file)) || !PathFilter.excludes(filter, own(file));
    },
  });
  return {
    dir: path.join(root, dir),
    ships: (target) => {
      const file = BuildConfig.toPosix({ path, relative: path.relative(root, target) });
      return (
        file === dir ||
        fileShips(file) ||
        files.some((one) => one.startsWith(`${file}/`) && fileShips(one))
      );
    },
  } satisfies Package;
});

/** Links and images lead to a file or folder in the Repo. */
const checkPaths = Effect.fnUntraced(function* (options: {
  readonly root: string;
  readonly doc: Doc;
}) {
  const { root, doc } = options;
  const { location, dir, shipsIn, pointers } = doc;
  const draft = yield* Draft.Draft;
  const findings = yield* Findings.Findings;
  const path = yield* Path.Path;
  const isUnder = ({ target, folder }: { readonly target: string; readonly folder: string }) =>
    target === folder || target.startsWith(`${folder}${path.sep}`);
  const pointing = [
    ...pointers.links.map((url) => ({ url, says: "links to" })),
    ...pointers.images.map((url) => ({ url, says: "shows the image" })),
  ];
  for (const { url, says } of pointing) {
    for (const to of Markdown.pathOf(url)) {
      const target = path.resolve(dir, to);
      // Outside the Repo, what is there differs by machine.
      if (!isUnder({ target, folder: root })) {
        yield* findings.report({
          location,
          problem: `${says} ${url}, which is outside the repo`,
          fix: Findings.manual("point it at a file that exists, or remove it"),
        });
      } else if (Option.exists(shipsIn, ({ dir: folder }) => !isUnder({ target, folder }))) {
        yield* findings.report({
          location,
          problem: `${says} ${url}, which is outside the package`,
          fix: Findings.manual(
            "point it at a file in the package, which is all that ships, or remove it",
          ),
        });
      } else if (!(yield* draft.exists(target))) {
        yield* findings.report({
          location,
          problem: `${says} ${url}, which doesn't exist`,
          fix: Findings.manual("point it at a file that exists, or remove it"),
        });
      } else if (Option.exists(shipsIn, ({ ships }) => !ships(target))) {
        yield* findings.report({
          location,
          problem: `${says} ${url}, which the package doesn't ship`,
          fix: Findings.manual("point it at a file its files field lists, or add the file there"),
        });
      }
    }
  }
});

/** Each skill named is in one of `folders`, absolute; unchecked when there are none. */
const checkSkills = Effect.fnUntraced(function* (options: {
  readonly folders: ReadonlyArray<string>;
  readonly doc: Doc;
}) {
  const { folders, doc } = options;
  const draft = yield* Draft.Draft;
  const findings = yield* Findings.Findings;
  const path = yield* Path.Path;
  for (const name of folders.length === 0 ? [] : doc.pointers.skills) {
    const found = yield* Effect.findFirst(folders, (folder) =>
      draft.exists(path.join(folder, name, "SKILL.md")),
    );
    if (Option.isNone(found)) {
      yield* findings.report({
        location: doc.location,
        problem: `names the skill [[${name}]], which doesn't exist`,
        fix: Findings.manual("name a skill that exists, or remove it"),
      });
    }
  }
});

/**
 * A router has one block, of entries alone, which links to every other
 * Markdown file, and every folder, in its folder.
 */
const checkRouter = Effect.fnUntraced(function* (options: {
  readonly doc: Doc;
  /** Every file that counts, absolute. */
  readonly files: ReadonlyArray<string>;
}) {
  const { doc, files } = options;
  const { location, dir, text } = doc;
  const findings = yield* Findings.Findings;
  const path = yield* Path.Path;
  const lines = text.split("\n");
  const block = AiDocsRouter.blockIn(lines);
  if (block._tag !== "Found") {
    // Without a block to read, what it lists is unknown, so nothing it lacks is reported.
    return yield* findings.report({
      location,
      problem: block._tag === "Missing" ? "has no router block" : block.problem,
      fix: Findings.manual(
        `list what is beside it, one entry a line, between ${AiDocsRouter.OPEN} and ${AiDocsRouter.CLOSE}`,
      ),
    });
  }
  const inside = lines.slice(block.open + 1, block.close);
  for (const line of AiDocsRouter.notEntries(inside)) {
    yield* findings.report({
      location,
      problem: `has a line in its router block that isn't an entry: ${line.trim()}`,
      fix: Findings.manual(
        "make it - [name](link): what it holds and when to open it, or move it out of the block",
      ),
    });
  }
  // Only the block's links list what is beside it: a link elsewhere is prose.
  const linked = Markdown.pointersIn(inside.join("\n"))
    .links.flatMap(Markdown.pathOf)
    .map((to) => path.resolve(dir, to));
  const inDir = files
    .filter((file) => file.startsWith(`${dir}${path.sep}`))
    .map((file) => path.relative(dir, file).split(path.sep));
  const beside = Array.dedupe(
    inDir.flatMap(([first = "", ...deeper]) => {
      const target = path.join(dir, first);
      if (deeper.length > 0) {
        const isLinked = linked.some((to) => AiDocsRouter.leadsTo({ path, to, folder: target }));
        return isLinked ? [] : [`./${first}/`];
      }
      return !isMarkdown(first) || first === ROUTER || linked.includes(target)
        ? []
        : [`./${first}`];
    }),
  );
  for (const missing of beside) {
    yield* findings.report({
      location,
      problem: `has no link to ${missing}`,
      fix: Findings.manual("add one, saying what it holds and when to open it"),
    });
  }
});

/**
 * Checks every Markdown file `PATTERNS` cover, and reports what is wrong to
 * `Findings`. `keptFiles` is every file in the Repo git doesn't ignore, from
 * the root; it isn't run in a Repo with neither `ai-docs/` nor `work/`, which
 * needs no git.
 *
 * @internal
 */
export const check = Effect.fn("AiDocs.check")(function* <E, R>(options: {
  readonly root: string;
  readonly keptFiles: Effect.Effect<ReadonlyArray<string>, E, R>;
}) {
  const { root, keptFiles } = options;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const inRoot = (file: string) => path.join(root, file);
  const anyFolder = yield* Effect.findFirst(FOLDERS, (folder) => draft.exists(inRoot(folder)));
  if (Option.isNone(anyFolder)) {
    return { checked: 0 } satisfies Checked;
  }

  const files = yield* Effect.filter(
    (yield* keptFiles)
      .filter((file) => !file.split("/").includes("node_modules"))
      // By code point, not locale, so the order is the same on every machine.
      .toSorted(),
    (file) => draft.exists(inRoot(file)),
    { concurrency: 16 },
  );
  const docs = files.filter(isMarkdown).filter(isAiDoc);
  const folders = yield* Effect.filter(SKILL_FOLDERS.map(inRoot), (folder) => draft.exists(folder));

  const packages = new Map<string, Package>();
  for (const file of docs) {
    const location = inRoot(file);
    const shipsIn = yield* packageOf(file).pipe(
      Option.map((dir) =>
        Effect.gen(function* () {
          const known = packages.get(dir) ?? (yield* packageAt({ root, dir, files }));
          packages.set(dir, known);
          return known;
        }),
      ),
      Effect.transposeOption,
    );
    const text = yield* draft.readFileString(location);
    const doc: Doc = {
      location,
      dir: path.dirname(location),
      shipsIn,
      text,
      pointers: Markdown.pointersIn(text),
    };
    yield* checkPaths({ root, doc });
    yield* checkSkills({ folders, doc });
    if (path.basename(location) === ROUTER) {
      yield* checkRouter({ doc, files: files.map(inRoot) });
    }
  }
  return { checked: docs.length } satisfies Checked;
});
