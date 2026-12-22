/**
 * Holding the Repo's `peers` catalog, the ranges its Libraries accept, to the
 * versions the Repo installs.
 */
import * as Effect from "effect/Effect";
import * as Result from "effect/Result";
import * as SemVer from "effect/SemVer";
import * as SemVerRange from "effect/SemVerRange";
import * as Findings from "@camocado/clikit/Findings";
import * as Members from "../Members.ts";

/** The catalog of the ranges a Repo's Libraries accept as peers. */
const PEERS = "peers";

/**
 * Reports each entry of the `peers` catalog whose range doesn't allow the
 * version another catalog has for the same name. Widening a range and raising
 * it mean different things, so which is a person's to decide.
 *
 * **Details**
 *
 * An entry elsewhere that isn't one exact version, such as a range or an
 * `npm:` alias, has no version to compare. A `peers` entry that can't be read
 * as a range is reported as that, when another catalog has a version for it.
 *
 * @internal
 */
export const checkPeers = Effect.gen(function* () {
  const findings = yield* Findings.Findings;
  const { file, entries } = yield* (yield* Members.Members).catalogs;
  const { [PEERS]: peers = {}, ...others } = entries;
  for (const [name, range] of Object.entries(peers)) {
    const versions = Object.entries(others).flatMap(([catalog, listed]) => {
      const version = Result.getOrUndefined(SemVer.parse(listed[name] ?? ""));
      return version === undefined ? [] : [{ catalog, version }];
    });
    const accepted = Result.getOrUndefined(SemVerRange.parse(range));
    if (accepted === undefined) {
      if (versions.length > 0) {
        yield* findings.report({
          location: file,
          problem: `the ${PEERS} catalog has ${name} at ${range}, which isn't a version range rk can read`,
          fix: Findings.manual("write it as a range, such as ~1.2.3"),
        });
      }
      continue;
    }
    for (const { catalog, version } of versions) {
      if (!SemVerRange.matches(accepted, version)) {
        yield* findings.report({
          location: file,
          problem: `the ${PEERS} catalog has ${name} at ${range}, which doesn't allow ${SemVer.format(version)}, its version in the ${catalog} catalog`,
          fix: Findings.manual(`widen or raise the range in ${PEERS}, or change the version`),
        });
      }
    }
  }
});
