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

/**
 * The file that marks a Repo's root, and holds its catalogs.
 *
 * @internal
 */
export const WORKSPACE_FILE = "pnpm-workspace.yaml";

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

/** Whether `range` allows `version`. One that isn't a range allows nothing. */
const allows = (range: string, version: SemVer.SemVer) =>
  Result.match(SemVerRange.parse(range), {
    onFailure: () => false,
    onSuccess: (parsed) => SemVerRange.matches(parsed, version),
  });

/**
 * Reports each entry of the `peers` catalog whose range doesn't allow the
 * version another catalog has for the same name. Widening a range and raising
 * it mean different things, so which is a person's to decide.
 *
 * **Details**
 *
 * An entry elsewhere that isn't one exact version, such as a range or an
 * `npm:` alias, has no version to compare.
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
    for (const [catalog, entries] of others) {
      const version = entries?.[name];
      const parsed = version === undefined ? undefined : SemVer.parse(version);
      if (parsed !== undefined && Result.isSuccess(parsed) && !allows(range, parsed.success)) {
        yield* findings.report({
          location: file,
          problem: `the ${PEERS} catalog has ${name} at ${range}, which doesn't allow ${version}, its version in the ${catalog} catalog`,
          fix: Findings.manual(`widen or raise the range in ${PEERS}, or change the version`),
        });
      }
    }
  }
});
