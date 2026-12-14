/**
 * Adding an area, `work/<area>/`: its files, its line in `work/ROUTER.md`, and
 * the lines of `.gitignore` and the `aiDocs` patterns every area needs.
 *
 * What is there already is kept: a router, `.gitignore` and the settings only
 * gain what they lack.
 */
import { Effect, Path } from "effect";
import * as Draft from "@camocado/clikit/Draft";
import * as Template from "@camocado/clikit-repo/Template";
import * as Clean from "./clean.ts";
import * as Model from "./model.ts";
import * as RepoError from "./repo-error.ts";
import * as Settings from "./settings.ts";
import * as SettingsFile from "./settings-file.ts";

/** Where a Repo keeps its areas, from the root. */
const WORK = "work";

/** The patterns that cover the AI docs of `work/` and of every area, but not what agents produce there. */
const AI_DOCS: Settings.AiDocs = [`${WORK}/*.md`, `${WORK}/_adrs/*`, `${WORK}/*/_ai-docs/*`];

/**
 * An area that isn't there yet, as `find` gives it.
 *
 * @internal
 */
export interface NewArea {
  /** Its folder's name. */
  readonly name: Model.AreaName;
  /** Its folder, absolute. */
  readonly dir: string;
}

/**
 * The new area a person named `input`. Fails with `RepoError.InvalidAreaName`
 * for a name an area can't have, and `RepoError.AlreadyExists` for one taken.
 *
 * @internal
 */
export const find = Effect.fn("Areas.find")(function* (options: {
  readonly root: string;
  readonly input: string;
}) {
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const name = yield* Model.decodeAreaName(options.input);
  const dir = path.join(options.root, WORK, name);
  if (yield* draft.exists(dir)) {
    return yield* new RepoError.AlreadyExists({ dir });
  }
  return { name, dir } satisfies NewArea;
});

/** `client-work` as a heading: `Client work`. */
const titleOf = (name: Model.AreaName) =>
  `${name.charAt(0).toUpperCase()}${name.slice(1).replaceAll("-", " ")}`;

/** `router` with `line` last under its `## Areas`, which it gains at its end when it has none. */
const withArea = (router: string, line: string) => {
  const lines = router.split("\n");
  const heading = lines.findIndex((one) => /^## Areas\s*$/.test(one));
  if (heading === -1) {
    return `${router.trimEnd()}\n\n## Areas\n\n${line}\n`;
  }
  const next = lines.findIndex((one, index) => index > heading && /^##? /.test(one));
  const section = lines.slice(heading + 1, next === -1 ? lines.length : next);
  const last = section.findLastIndex((one) => one.trim() !== "");
  const added = last === -1 ? ["", line] : [line];
  return lines.toSpliced(heading + 1 + last + 1, 0, ...added).join("\n");
};

/** `gitignore` with what keeps all but the `.gitkeep` of each area's folders out of git. */
const withIgnored = (gitignore: string) => {
  const present = new Set(gitignore.split("\n").map((line) => line.trimEnd()));
  const missing = Object.values(Clean.FOLDERS).flatMap((folder) => {
    const ignored = `${WORK}/*/${folder}/*`;
    const kept = `!${WORK}/*/${folder}/.gitkeep`;
    if (!present.has(ignored)) {
      // Both: an exception only counts after the line it is to.
      return [ignored, kept];
    }
    return present.has(kept) ? [] : [kept];
  });
  if (missing.length === 0) {
    return gitignore;
  }
  const before = gitignore.trimEnd();
  return `${before === "" ? "" : `${before}\n\n`}${missing.join("\n")}\n`;
};

/**
 * Holds `area` in the Draft, with all that goes with it. For the first area,
 * that includes `work/`'s own router and glossary.
 *
 * @internal
 */
export const plan = Effect.fn("Areas.plan")(function* (options: {
  readonly root: string;
  /** The folder of `ai-doc`'s templates, absolute. */
  readonly templatesDir: string;
  readonly area: NewArea;
  readonly purpose: Model.AreaPurpose;
}) {
  const { root, templatesDir, area, purpose } = options;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const settings = yield* Settings.Current;

  /** Holds each file of a template on its own, so a dry run lists them all, unless `to` has it. */
  const add = Effect.fnUntraced(function* (name: string, to: string) {
    const { files } = yield* Template.read({ dir: path.join(templatesDir, name) });
    for (const [file, text] of files) {
      const target = path.join(to, file);
      if (!(yield* draft.exists(target))) {
        yield* draft.writeFileString(
          target,
          text.replaceAll("{{title}}", titleOf(area.name)).replaceAll("{{name}}", area.name),
        );
      }
    }
  });

  const router = path.join(root, WORK, "ROUTER.md");
  // A router of the Repo's own may not link to a glossary, so it gets none.
  if (!(yield* draft.exists(router))) {
    yield* add("work", path.join(root, WORK));
  }
  yield* draft.writeFileString(
    router,
    withArea(
      yield* draft.readFileString(router),
      `- [${area.name}/](./${area.name}/_ai-docs/ROUTER.md): ${purpose}`,
    ),
  );
  yield* add("area", area.dir);

  const gitignore = path.join(root, ".gitignore");
  yield* draft.writeFileString(
    gitignore,
    withIgnored((yield* draft.exists(gitignore)) ? yield* draft.readFileString(gitignore) : ""),
  );
  yield* SettingsFile.hold(root, {
    ...settings,
    aiDocs: [
      ...settings.aiDocs,
      ...AI_DOCS.filter((pattern) => !settings.aiDocs.includes(pattern)),
    ],
  });
});
