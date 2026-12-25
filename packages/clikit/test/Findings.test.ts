import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Draft from "@camocado/clikit/Draft";
import * as Findings from "@camocado/clikit/Findings";
import * as InMemory from "./utils/inMemory.ts";

/**
 * What rules find, through the service alone. How a command prints Findings,
 * and what `--fix` does with them, is in `Check.test.ts`.
 */

/** Runs `rules` over `files`: the Findings they gave, and the changes the Draft then holds. */
const foundIn = <E>(
  files: Readonly<Record<string, string>>,
  rules: Effect.Effect<void, E, Draft.Draft | Findings.Findings>,
) =>
  Effect.gen(function* () {
    const findings = yield* Findings.make;
    yield* rules.pipe(Effect.provideService(Findings.Findings, findings));
    const draft = yield* Draft.Draft;
    return { findings: yield* findings.reported, changes: yield* draft.changes };
  }).pipe(InMemory.withFiles(files));

describe("Findings.reportAll", () => {
  it.effect("gives no Finding for an empty list", () =>
    Effect.gen(function* () {
      expect((yield* foundIn({}, Findings.reportAll([]))).findings).toEqual([]);
    }),
  );

  it.effect("gives each Finding of a list, in its order", () =>
    Effect.gen(function* () {
      const list = [
        { location: "/repo/b.txt", problem: "has no owner", fix: Findings.manual("name one") },
        { location: "/repo/a.txt", problem: "is wrong", fix: Findings.unknown },
      ];
      expect((yield* foundIn({}, Findings.reportAll(list))).findings).toEqual(list);
    }),
  );
});

describe("Findings.keepFile", () => {
  const FILE = "/repo/LICENSE";
  const keepLicense = Findings.keepFile({
    path: FILE,
    contents: "MIT",
    missing: "has no license",
    different: "has another license",
  });

  it.effect("finds a file that is missing, and creates it", () =>
    Effect.gen(function* () {
      expect(yield* foundIn({}, keepLicense)).toEqual({
        findings: [
          {
            location: FILE,
            problem: "has no license",
            fix: { _tag: "Automatic", lines: ["--fix creates it"] },
          },
        ],
        changes: [{ _tag: "Create", path: FILE }],
      });
    }),
  );

  it.effect("finds a file whose text differs, and rewrites it", () =>
    Effect.gen(function* () {
      expect(yield* foundIn({ [FILE]: "GPL" }, keepLicense)).toEqual({
        findings: [
          {
            location: FILE,
            problem: "has another license",
            fix: { _tag: "Automatic", lines: ["--fix rewrites it"] },
          },
        ],
        changes: [{ _tag: "Update", path: FILE }],
      });
    }),
  );

  it.effect("leaves a file that is right as it is, with no Finding", () =>
    Effect.gen(function* () {
      expect(yield* foundIn({ [FILE]: "MIT" }, keepLicense)).toEqual({ findings: [], changes: [] });
    }),
  );

  it.effect("writes the text it is given", () =>
    Effect.gen(function* () {
      const kept = yield* Effect.andThen(
        keepLicense,
        Effect.flatMap(Draft.Draft, (draft) => draft.readFileString(FILE)),
      ).pipe(
        Effect.provideServiceEffect(Findings.Findings, Findings.make),
        InMemory.withFiles({ [FILE]: "GPL" }),
      );
      expect(kept).toBe("MIT");
    }),
  );
});
