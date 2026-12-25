/**
 * Adding an area, `work/<area>/`: its files, its entry in `work/+router.md`, and
 * the lines of `.gitignore` every area needs. And removing one: its folder and
 * its entry, leaving what every area shares. The AI docs' convention already
 * covers every area, so neither changes the settings.
 *
 * What is there already is kept: `work/+router.md` only gains the area's entry,
 * through `AiDocsRouter`, and `.gitignore` what it lacks. The one entry replaced is
 * a deleted area's, by a new one of its name.
 */
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Draft from "@camocado/clikit/Draft";
import * as AreaFiles from "./internal/areaFiles.ts";
import * as Folders from "./Folders.ts";
import * as Members from "./Members.ts";
import * as Model from "./Model.ts";
import * as RepoError from "./RepoError.ts";
import * as AiDocsRouter from "./AiDocsRouter.ts";

const { WORK } = Folders;

/**
 * An area: one that isn't there yet, as `decodeNew` gives it, or one that is,
 * as `decodeExisting` gives it.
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
 */
export const decodeNew = Effect.fn("Areas.decodeNew")(function* (input: string) {
  const { root } = yield* Members.Members;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const name = yield* Model.decodeAreaName(input);
  const dir = path.join(root, WORK, name);
  if (yield* draft.exists(dir)) {
    return yield* RepoError.AlreadyExists.make({ dir });
  }
  return { name, dir } satisfies Area;
});

/**
 * The areas there are, by name: each folder in `work/` with a name an area can
 * have, so `_adrs/` and the files beside them are none.
 */
export const list = Effect.fn("Areas.list")(function* () {
  const { root } = yield* Members.Members;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const work = path.join(root, WORK);
  if (!(yield* draft.exists(work))) {
    return [];
  }
  const names = (yield* draft.readDirectory(work)).filter(Schema.is(Model.AreaName));
  const folders = yield* Effect.filter(names, (name) =>
    // Only a folder can be read as one.
    Effect.isSuccess(draft.readDirectory(path.join(work, name))),
  );
  // By code point, not locale, so the order is the same on every machine.
  return folders.toSorted();
});

/**
 * The area there is that a person named `input`. Fails with
 * `RepoError.UnknownArea`, listing those there are, for any other.
 */
export const decodeExisting = Effect.fn("Areas.decodeExisting")(function* (input: string) {
  const { root } = yield* Members.Members;
  const path = yield* Path.Path;
  const available = yield* list();
  const name = Option.getOrUndefined(Schema.decodeOption(Model.AreaName)(input.trim()));
  if (name === undefined || !available.includes(name)) {
    return yield* RepoError.UnknownArea.make({ areaName: input, available });
  }
  return { name, dir: path.join(root, WORK, name) } satisfies Area;
});

/** An area's entry in `work/+router.md`. */
const entryFor = (name: Model.AreaName, purpose: Model.AreaPurpose) =>
  `- [${name}/](./${name}/${Folders.AREA_AI_DOCS}/${AiDocsRouter.FILE}): ${purpose}`;

/** `gitignore` with what keeps all but the `.gitkeep` of each area's folders out of git. */
const withIgnored = (gitignore: string) => {
  const present = new Set(gitignore.split("\n").map((line) => line.trimEnd()));
  const missing = Object.values(Folders.EMPTIED).flatMap((folder) => {
    const ignored = `${WORK}/*/${folder}/*`;
    const kept = `!${WORK}/*/${folder}/${Folders.KEPT}`;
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
 */
export const plan = Effect.fn("Areas.plan")(function* (options: {
  readonly area: Area;
  readonly purpose: Model.AreaPurpose;
}) {
  const { area, purpose } = options;
  const { root } = yield* Members.Members;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  /** Holds each of `files` in `to` on its own, so a dry run lists them all, unless `to` has it. */
  const add = Effect.fnUntraced(function* (files: Readonly<Record<string, string>>, to: string) {
    for (const [file, text] of Object.entries(files)) {
      const target = path.join(to, file);
      if (!(yield* draft.exists(target))) {
        yield* draft.writeFileString(target, text);
      }
    }
  });

  const router = path.join(root, WORK, AiDocsRouter.FILE);
  yield* AiDocsRouter.ensureReadable(router);
  // A router of the Repo's own may not link to a glossary, so the glossary comes only with rk's.
  if (!(yield* draft.exists(router))) {
    yield* add({ "GLOSSARY.md": AreaFiles.workGlossary }, path.join(root, WORK));
  }
  // Replaces the entry an area of this name, deleted since, left there: its purpose is out of date.
  yield* AiDocsRouter.addEntry({
    file: router,
    whenMissing: AreaFiles.workRouter,
    folder: area.dir,
    entry: entryFor(area.name, purpose),
  });
  yield* add(AreaFiles.area({ name: area.name, purpose }), area.dir);

  const gitignore = path.join(root, ".gitignore");
  yield* draft.writeFileString(
    gitignore,
    withIgnored((yield* draft.exists(gitignore)) ? yield* draft.readFileString(gitignore) : ""),
  );
});

/**
 * Holds in the Draft the removal of `area`'s folder, everything in it, and its
 * entry in `work/+router.md`. What every area shares, in `.gitignore`, stays.
 */
export const planRemove = Effect.fn("Areas.planRemove")(function* (options: {
  readonly area: Area;
}) {
  const { area } = options;
  const { root } = yield* Members.Members;
  const draft = yield* Draft.Draft;
  const path = yield* Path.Path;
  const router = path.join(root, WORK, AiDocsRouter.FILE);
  yield* AiDocsRouter.ensureReadable(router);
  // One removal, not one for each file: it is reported, and held, as the folder.
  yield* draft.remove(area.dir);
  yield* AiDocsRouter.removeEntry({
    file: router,
    folder: area.dir,
  });
});
