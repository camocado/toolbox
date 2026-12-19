/**
 * The catalogs of the Repo's workspace file, and holding its `peers` catalog,
 * the ranges its Libraries accept, to the versions the Repo installs.
 */
import { Effect, Path, Result, Schema, SemVer, SemVerRange } from "effect";
import * as Yaml from "effect/encoding/Yaml";
import * as Draft from "@camocado/clikit/Draft";
import * as Findings from "@camocado/clikit/Findings";
import * as PackageManager from "@camocado/clikit/repo/PackageManager";
import * as Members from "./members.ts";

/** The file that holds a Repo's catalogs. */
const WORKSPACE_FILE = "pnpm-workspace.yaml";

/** The catalog of the ranges a Repo's Libraries accept as peers. */
const PEERS = "peers";

// An empty file, and an empty catalog, are null in YAML; pnpm takes both.
const Catalog = Schema.NullOr(Schema.Record(Schema.String, Schema.String));
const Workspace = Schema.NullOr(
  Schema.Struct({
    catalog: Schema.optionalKey(Catalog),
    catalogs: Schema.optionalKey(Schema.NullOr(Schema.Record(Schema.String, Catalog))),
  }),
);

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
  const draft = yield* Draft.Draft;
  const findings = yield* Findings.Findings;
  const { root } = yield* Members.Members;
  const file = (yield* Path.Path).join(root, WORKSPACE_FILE);
  if (!(yield* draft.exists(file))) {
    return;
  }
  const workspace = yield* Effect.fromResult(Yaml.parse(yield* draft.readFileString(file))).pipe(
    Effect.flatMap(Schema.decodeUnknownEffect(Workspace)),
    Effect.mapError(
      (error) => new PackageManager.InvalidWorkspace({ path: file, issue: error.message }),
    ),
  );
  const { [PEERS]: peers, ...named } = workspace?.catalogs ?? {};
  const others = [["default", workspace?.catalog] as const, ...Object.entries(named)];
  for (const [name, range] of Object.entries(peers ?? {})) {
    const versions = others.flatMap(([catalog, entries]) => {
      const version = Result.getOrUndefined(SemVer.parse(entries?.[name] ?? ""));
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
