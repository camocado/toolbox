/**
 * A Draft whose files are held in memory, for testing code that changes files
 * through the Draft without a disk.
 *
 * @since 1.0.0
 */
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as Draft from "../Draft.ts";
import * as HeldChanges from "../internal/heldChanges.ts";
import * as Paths from "../internal/paths.ts";

interface Memory {
  readonly files: ReadonlyMap<string, string>;
  /** Every directory: those holding a file, and those a change left empty. */
  readonly dirs: ReadonlySet<string>;
}

const applyTo = (memory: Memory, change: HeldChanges.HeldChange): Memory =>
  HeldChanges.HeldChange.$match(change, {
    Write: ({ path, contents }) => ({
      files: new Map(memory.files).set(path, contents),
      dirs: new Set([...memory.dirs, ...Paths.parentsOf(path)]),
    }),
    Remove: ({ path }) => ({
      files: new Map(
        [...memory.files].filter(([file]) => !Paths.isWithin({ dir: path, path: file })),
      ),
      dirs: new Set([...memory.dirs].filter((dir) => !Paths.isWithin({ dir: path, path: dir }))),
    }),
  });

const makeMemory = Effect.fnUntraced(function* (initial: Readonly<Record<string, string>>) {
  const files = new Map(Object.entries(initial));
  const memory = yield* Ref.make<Memory>({
    files,
    dirs: new Set([...files.keys()].flatMap(Paths.parentsOf)),
  });
  return yield* HeldChanges.make({
    readFileString: (path) =>
      Ref.get(memory).pipe(
        Effect.flatMap(({ files }) => {
          const contents = files.get(path);
          return contents === undefined
            ? Paths.notFound({ method: "readFileString", path })
            : Effect.succeed(contents);
        }),
      ),
    exists: (path) =>
      Ref.get(memory).pipe(Effect.map(({ files, dirs }) => files.has(path) || dirs.has(path))),
    readDirectory: (path) =>
      Ref.get(memory).pipe(
        Effect.flatMap(({ files, dirs }) =>
          dirs.has(path)
            ? Effect.succeed(
                [...files.keys(), ...dirs]
                  .filter((entry) => Paths.isChild({ dir: path, path: entry }))
                  .map((entry) => Paths.nameIn({ dir: path, path: entry })),
              )
            : Paths.notFound({ method: "readDirectory", path }),
        ),
      ),
    apply: (change) => Ref.update(memory, (now) => applyTo(now, change)),
  });
});

/**
 * A Draft over files held in memory, for tests: `files` maps each absolute
 * path to its text, and the directories holding them are there too.
 *
 * **Details**
 *
 * A commit applies the changes to those files, so later reads see them. A
 * directory stays when what it held is removed, as on a disk.
 *
 * **Example** (A test's Draft)
 *
 * ```ts
 * import * as TestDraft from "@camocado/clikit/testing/TestDraft"
 *
 * const layer = TestDraft.layer({ files: { "/repo/README.md": "# Repo" } })
 * ```
 *
 * @category layers
 * @since 1.0.0
 */
export const layer = (options: {
  /** Each absolute path, mapped to the file's text. */
  readonly files: Readonly<Record<string, string>>;
}) => Layer.effect(Draft.Draft, makeMemory(options.files));
