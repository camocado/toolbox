/**
 * Adding an area, `work/<area>/`: its files, its line in `work/ROUTER.md`, and
 * the lines of `.gitignore` and the `aiDocs` patterns every area needs. And
 * removing one: its folder and its line, leaving what every area shares.
 *
 * What is there already is kept: a router, `.gitignore` and the settings only
 * gain what they lack. The one line replaced is a deleted area's, by a new one of its name.
 */
import { Effect, Option, Path, Schema } from "effect";
import * as Draft from "@camocado/clikit/Draft";
import * as Template from "@camocado/clikit-repo/Template";
import * as Clean from "./clean.ts";
import * as Model from "./model.ts";
import * as RepoError from "./repo-error.ts";
import * as Settings from "./settings.ts";
import * as SettingsFile from "./settings-file.ts";

const WORK = Clean.AREAS_FOLDER;

/** The patterns that cover the AI docs of `work/` and of every area, but not what agents produce there. */
const AI_DOCS: Settings.AiDocs = [`${WORK}/*.md`, `${WORK}/_adrs/*`, `${WORK}/*/_ai-docs/*`];

/**
 * An area: one that isn't there yet, as `decodeNew` gives it, or one that is,
 * as `decodeExisting` gives it.
 *
 * @internal
 */
export interface Area {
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
export const decodeNew = Effect.fn("Areas.decodeNew")(function* (options: {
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
  return { name, dir } satisfies Area;
});

/**
 * The areas there are, by name: each folder in `work/` with a name an area can
 * have, so `_adrs/` and the files beside them are none.
 *
 * @internal
 */
export const list = Effect.fn("Areas.list")(function* (root: string) {
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const work = path.join(root, WORK);
  if (!(yield* draft.exists(work))) {
    return [];
  }
  // By code point, not locale, so the order is the same on every machine.
  return (yield* draft.readDirectory(work)).filter(Schema.is(Model.AreaName)).toSorted();
});

/**
 * The area there is that a person named `input`. Fails with
 * `RepoError.UnknownArea`, listing those there are, for any other.
 *
 * @internal
 */
export const decodeExisting = Effect.fn("Areas.decodeExisting")(function* (options: {
  readonly root: string;
  readonly input: string;
}) {
  const path = yield* Path.Path;
  const available = yield* list(options.root);
  const name = Option.getOrUndefined(Schema.decodeOption(Model.AreaName)(options.input.trim()));
  if (name === undefined || !available.includes(name)) {
    return yield* new RepoError.UnknownArea({ areaName: options.input, available });
  }
  return { name, dir: path.join(options.root, WORK, name) } satisfies Area;
});

/** The start of an area's line in a router, up to its purpose. */
const linkTo = (name: Model.AreaName) => `- [${name}/](./${name}/_ai-docs/ROUTER.md)`;

/** `client-work` as a heading: `Client work`. */
const titleOf = (name: Model.AreaName) =>
  `${name.charAt(0).toUpperCase()}${name.slice(1).replaceAll("-", " ")}`;

/**
 * `router` with the area's line last under its `## Areas`, which it gains at its
 * end when it has none. A line left by an area of that name, deleted since, is replaced.
 */
const withArea = (options: {
  readonly router: string;
  readonly name: Model.AreaName;
  readonly purpose: Model.AreaPurpose;
}) => {
  const { router, name, purpose } = options;
  const link = linkTo(name);
  const line = `${link}: ${purpose}`;
  const lines = router.split("\n");
  const left = lines.findIndex((one) => one.startsWith(link));
  if (left !== -1) {
    return lines.with(left, line).join("\n");
  }
  const heading = lines.findIndex((one) => /^## Areas\s*$/.test(one));
  if (heading === -1) {
    return `${router.trimEnd()}\n\n## Areas\n\n${line}\n`;
  }
  const next = lines.findIndex((one, index) => index > heading && /^#{1,6} /.test(one));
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
  readonly area: Area;
  readonly purpose: Model.AreaPurpose;
}) {
  const { root, templatesDir, area, purpose } = options;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const settings = yield* Settings.Current;

  /** Holds each file of a template on its own, so a dry run lists them all, unless `to` has it. */
  const add = Effect.fnUntraced(function* (options: {
    readonly template: "area" | "work";
    readonly to: string;
  }) {
    const { template, to } = options;
    const { files } = yield* Template.read({ dir: path.join(templatesDir, template) });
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
    yield* add({ template: "work", to: path.join(root, WORK) });
  }
  yield* draft.writeFileString(
    router,
    withArea({ router: yield* draft.readFileString(router), name: area.name, purpose }),
  );
  yield* add({ template: "area", to: area.dir });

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

/**
 * Holds in the Draft the removal of `area`'s folder, everything in it, and its
 * line in `work/ROUTER.md`. What every area shares, in `.gitignore` and the
 * settings, stays.
 *
 * @internal
 */
export const planRemove = Effect.fn("Areas.planRemove")(function* (options: {
  readonly root: string;
  readonly area: Area;
}) {
  const { root, area } = options;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  // One removal, not one for each file: it is reported, and held, as the folder.
  yield* draft.remove(area.dir);
  const router = path.join(root, WORK, "ROUTER.md");
  if (yield* draft.exists(router)) {
    const text = yield* draft.readFileString(router);
    const link = linkTo(area.name);
    yield* draft.writeFileString(
      router,
      text
        .split("\n")
        .filter((line) => !line.startsWith(link))
        .join("\n"),
    );
  }
});
