/**
 * The core of every package operation.
 *
 * A planner reads the Repo through `Members` and holds what carries the
 * operation out in CliKit's Draft, for its command to commit. What it returns
 * is what it decided, such as the new package's name. Every refusal happens
 * before it holds anything, so a command can ask for what was missing and plan
 * again, and a commit only fails when the disk or a tool does.
 *
 * Each but `create` of a private package ends by writing what `check` would, so
 * it leaves nothing for a check to fix.
 *
 * Paths are absolute inside, under the Repo's real root, and relative only
 * at the edges: in text written into config files (relative, with `/`), and in
 * messages shown to people (relative to the root). Planners take the platform's
 * `Path` service from context, the same one the disk work uses.
 */
import { Effect, Path, Schema } from "effect";
import * as Draft from "@camocado/clikit/Draft";
import * as Findings from "@camocado/clikit/Findings";
import * as DependencyGraph from "@camocado/clikit-repo/DependencyGraph";
import * as PackageJson from "@camocado/clikit-repo/PackageJson";
import * as Template from "@camocado/clikit-repo/Template";
import * as TsConfig from "@camocado/clikit-repo/TsConfig";
import * as Manifest from "./Manifest.ts";
import * as Members from "./Members.ts";
import * as Rename from "./rename.ts";
import type * as Model from "./Model.ts";
import * as RepoError from "./RepoError.ts";
import * as Settings from "./Settings.ts";
import * as BuildConfig from "./build-config.ts";
import * as Dependencies from "./dependencies.ts";
import * as Packages from "./packages.ts";
import * as PublishFields from "./publish-fields.ts";
import * as RepoDependencies from "./repo-dependencies.ts";
import * as SourceImports from "./source-imports.ts";
import * as SettingsBlock from "./settings-block.ts";

/** Something that needs a decision, as a check reports it to `Findings`. */
type Finding = Omit<Findings.Finding, "fixable">;

/**
 * A tool that runs once a command's changes are written, as the operator would type it.
 *
 * @internal
 */
export const Tool = Schema.Literals(["vp install", "vp fmt"]);
/**
 * A tool that runs once a command's changes are written, as the operator would type it.
 *
 * @internal
 */
export type Tool = typeof Tool.Type;

/**
 * The package a command creates or removes, as Results report it too.
 *
 * @internal
 */
export const PackageTarget = Schema.Struct({
  /** The package's name, scope included. */
  packageName: Schema.String,
  /** Absolute. */
  packagePath: Schema.String,
});
/**
 * The package a command creates or removes, as Results report it too.
 *
 * @internal
 */
export interface PackageTarget extends Schema.Schema.Type<typeof PackageTarget> {}

/**
 * What `create` decided: the package it creates.
 *
 * @internal
 */
export interface Create extends PackageTarget {}

/**
 * What `makePublic` decided: the package's name before and after the rename.
 *
 * @internal
 */
export interface MakePublic {
  /** The package's name before, in the private scope. */
  readonly from: string;
  /** The package's name after, in the public scope. */
  readonly to: string;
}

/**
 * What `remove` decided: the package it removes.
 *
 * @internal
 */
export interface Remove extends PackageTarget {
  /** A public package may also be on npm, which removing it here leaves untouched. */
  readonly wasPublic: boolean;
}

/**
 * The problem `check` reports when the Repo has public packages and no public
 * scope set.
 *
 * @internal
 */
export const PUBLIC_SCOPE_UNSET = `public packages exist but ${Settings.asWritten("publicScope")} is not set; set it to your npm scope, as ${Settings.asWritten("publicScope", "@your-scope")}`;

const dependentsOf = ({ members, path }: Packages.Current, name: string) =>
  DependencyGraph.dependents(DependencyGraph.make(members), name).map((dependent) => ({
    path: Packages.manifestPath({ path, member: dependent.package }),
    field: dependent.dependency.field,
  }));

/** Sync never deletes, so what a private package should not carry is reported instead. */
const privateLeftovers = (member: Members.Member, path: Path.Path): ReadonlyArray<Finding> => {
  const leftovers: Array<Finding> = [];
  const advice = "delete it or make the package public";
  if (member.hasBuildConfig) {
    leftovers.push({
      location: path.join(member.dir, BuildConfig.BUILD_CONFIG),
      problem: `private package has a build config; ${advice}`,
    });
  }
  if (member.manifest.publishConfig !== undefined) {
    leftovers.push({
      location: Packages.manifestPath({ path, member }),
      problem: `private package has publishConfig; ${advice}`,
    });
  }
  return leftovers;
};

/** A package name split into its scope, if it has one, and the rest. */
const splitName = (
  name: string,
): { readonly scope: string | undefined; readonly unscoped: string } => {
  const [own = "", ...rest] = name.split("/");
  return own.startsWith("@") && rest.length > 0
    ? { scope: own, unscoped: rest.join("/") }
    : { scope: undefined, unscoped: name };
};

/**
 * Each `workspace:` dependency whose name no member has, which pnpm would
 * refuse at the next install. A member of the same unscoped name is the likely fix.
 */
const unresolvedWorkspaceDependencies = (options: {
  readonly member: Members.Member;
  readonly names: ReadonlySet<string>;
  readonly path: Path.Path;
}): ReadonlyArray<Finding> => {
  const { member, names, path } = options;
  return Dependencies.workspaceEntries(member.manifest)
    .filter(({ name }) => !names.has(name))
    .map(({ field, name, specifier }) => {
      const candidates = [...names].filter(
        (candidate) =>
          candidate !== name && splitName(candidate).unscoped === splitName(name).unscoped,
      );
      const advice =
        candidates.length === 0
          ? "rename it or remove it"
          : `did you mean ${candidates.sort().join(" or ")}?`;
      return {
        location: Packages.manifestPath({ path, member }),
        problem: `${field} has ${name} (${specifier}), but no package in the Repo is named that; ${advice}`,
      };
    });
};

const outsideScope = (name: string, scope: string): string => {
  const { scope: own, unscoped } = splitName(name);
  const setting = SettingsBlock.asWrittenInRoot("publicScope", scope);
  const renamed = `${scope}/${unscoped}`;
  return own !== undefined
    ? `public package ${name} has scope ${own}, which does not match ${setting}; rename it to ${renamed}`
    : `public package ${name} has no scope, but ${setting} sets one; rename it to ${renamed}`;
};

/**
 * Brings every package in line with the Repo: holds what can be derived, and
 * returns what needs a decision. `created` is a package this run created, which
 * the Repo doesn't list yet.
 */
const sync = Effect.fnUntraced(function* (options: { readonly created?: string } = {}) {
  const draft = yield* Draft.Draft;
  const { fragments, at } = yield* Members.Members;
  const { root, members: listed, path } = yield* Packages.current;
  const { created } = options;
  const members =
    created === undefined || listed.some(({ dir }) => dir === created)
      ? listed
      : [...listed, yield* at(created)];
  const byName = new Map(
    members.flatMap((member) =>
      member.manifest.name === undefined ? [] : [[member.manifest.name, member] as const],
    ),
  );
  const scope = SettingsBlock.publicScope(Members.settingsOf(members));
  const findings: Array<Finding> = [];
  const names = new Set(byName.keys());
  for (const member of members) {
    findings.push(...unresolvedWorkspaceDependencies({ member, names, path }));
    if (member.kind === "root") {
      continue;
    }
    const manifest = Packages.manifestPath({ path, member });
    if (Packages.isPrivate(member)) {
      findings.push(...privateLeftovers(member, path));
      yield* PackageJson.edit(manifest, SourceImports.withSourceImports);
      continue;
    }
    // Imports after the merge, which may add the `exports` that call for them.
    yield* PackageJson.edit(manifest, (json) =>
      SourceImports.withSourceImports(PublishFields.withPublishFields(json, fragments.manifest)),
    );
    // The scope is the single source of truth once set; moving a package into it is a rename, by hand.
    const name = member.manifest.name;
    if (scope !== undefined && name !== undefined && !name.startsWith(`${scope}/`)) {
      findings.push({ location: manifest, problem: outsideScope(name, scope) });
    }

    const inRepoDeps = PackageJson.dependencies(
      member.manifest,
      Dependencies.BUILD_DEPENDENCY_FIELDS,
    ).flatMap(({ name }) => {
      const dependency = byName.get(name);
      return dependency === undefined ? [] : [{ name, dependency }];
    });
    for (const { name, dependency } of inRepoDeps) {
      if (Packages.isPrivate(dependency)) {
        findings.push({
          location: manifest,
          problem: `depends on private package ${name}; make ${name} public, or drop the dependency`,
        });
      }
    }
    // Written into the file, so relative to the package and with `/` on every platform.
    const references = inRepoDeps
      .filter(({ dependency }) => !Packages.isPrivate(dependency))
      .map(({ dependency }) =>
        BuildConfig.toPosix(
          path,
          path.join(path.relative(member.dir, dependency.dir), BuildConfig.BUILD_CONFIG),
        ),
      )
      .sort();
    const buildConfig = path.join(member.dir, BuildConfig.BUILD_CONFIG);
    if (!member.hasBuildConfig) {
      yield* draft.writeFileString(buildConfig, fragments.buildConfig);
    }
    // One that can't be read is a person's to mend, and no reason to stop checking the rest.
    yield* TsConfig.setReferences(buildConfig, references).pipe(
      Effect.catchTags({
        InvalidJson: ({ problem }) =>
          Effect.sync(() => findings.push({ location: buildConfig, problem })),
        InvalidTsConfig: ({ issue }) =>
          Effect.sync(() => findings.push({ location: buildConfig, problem: issue })),
      }),
    );
  }
  const anyPublic = members.some((m) => m.kind !== "root" && !Packages.isPrivate(m));
  if (anyPublic && scope === undefined) {
    findings.push({
      location: path.join(root, "package.json"),
      problem: PUBLIC_SCOPE_UNSET,
    });
  }
  return findings;
});

/**
 * Checks every package's manifest and build config against the Repo: holds
 * what can be derived in the Draft, and reports the rest to `Findings`.
 *
 * **Details**
 *
 * A package with `exports` has the `#src/*` import its tests use. A public
 * package also carries the publish fields, and a build config referencing
 * each public package in the Repo it builds against. What needs a decision,
 * such as a private package that still carries publish fields, is reported,
 * since a check never deletes.
 *
 * @internal
 */
export const check = Effect.fn("Plan.check")(function* () {
  const { report } = yield* Findings.Findings;
  yield* Effect.forEach(yield* sync(), report, { discard: true });
});

/** Adds settings to the root manifest. */
const recordSettings = Effect.fnUntraced(function* (recorded: SettingsBlock.Recorded) {
  const path = yield* Path.Path;
  const { root } = yield* Members.Members;
  yield* PackageJson.edit(path.join(root, "package.json"), (json) =>
    SettingsBlock.record(json, recorded),
  );
});

/** The scope a package is named into, and the settings to record when the Repo's named none. */
interface ResolvedScope {
  readonly scope: Settings.Scope;
  readonly toRecord?: SettingsBlock.Recorded;
}

/**
 * The scope a public package is named into: the Repo's own, or `given` when
 * the Repo has none yet, to be recorded as its public scope.
 */
const resolvePublicScope = Effect.fnUntraced(function* (
  { members }: Packages.Current,
  given: Settings.Scope | undefined,
) {
  const configured = SettingsBlock.publicScope(Members.settingsOf(members));
  if (given === undefined) {
    return { scope: configured ?? (yield* new RepoError.ScopeUnset()) } satisfies ResolvedScope;
  }
  if (configured === undefined) {
    return { scope: given, toRecord: { publicScope: given } } satisfies ResolvedScope;
  }
  return configured === given
    ? ({ scope: configured } satisfies ResolvedScope)
    : yield* new RepoError.ScopeMismatch({ configured, given });
});

/** The scope a private package is named into, to be recorded when the Repo's settings name none. */
const resolvePrivateScope = ({ members }: Packages.Current): ResolvedScope => {
  const settings = Members.settingsOf(members);
  const scope = SettingsBlock.privateScope(settings);
  return settings.privateScope === undefined
    ? { scope, toRecord: { privateScope: scope } }
    : { scope };
};

/** The package in `packages/` a person named by its `package.json` name. */
const findInPackages = (repo: Packages.Current, input: Model.PackageRef) =>
  Packages.find({
    ...repo,
    input,
    dirs: [Packages.PACKAGES_DIR],
    where: `${Packages.PACKAGES_DIR}/`,
  });

/** Refuse a member that would publish against a private package. */
const ensurePublishable = (
  { members }: Packages.Current,
  member: Pick<Members.Member, "dir" | "manifest">,
) => {
  const byName = new Map(members.map((m) => [m.manifest.name, m]));
  const privateDeps = PackageJson.dependencies(
    member.manifest,
    Dependencies.BUILD_DEPENDENCY_FIELDS,
  ).flatMap(({ name }) => {
    const dependency = byName.get(name);
    return dependency !== undefined && Packages.isPrivate(dependency) ? [name] : [];
  });
  return privateDeps.length > 0
    ? Effect.fail(
        new RepoError.DependsOnPrivate({
          dir: member.dir,
          dependencies: privateDeps,
        }),
      )
    : Effect.void;
};

/**
 * The step `pkg add --public` and `pkg make-public` share: drop `private` from
 * the member's manifest, then sync so it gains everything a public package carries.
 */
const publish = Effect.fnUntraced(function* (dir: string) {
  const path = yield* Path.Path;
  yield* PackageJson.edit(path.join(dir, "package.json"), ({ private: _private, ...json }) => json);
  yield* sync({ created: dir });
});

/**
 * The input to `makePublic`.
 *
 * @internal
 */
export interface MakePublicInput {
  /** The package's `package.json` name. */
  readonly name: Model.PackageRef;
  /** Names a scope for a repo that has none yet, which is then recorded in its settings. */
  readonly scope?: Settings.Scope | undefined;
}

/**
 * Plans making `packages/<name>` public.
 *
 * **Details**
 *
 * It renames the package into the Repo's public scope in every source file and
 * manifest, drops `private`, and syncs. It refuses a name no package in
 * `packages/` has, a package that is already public, and one that depends on
 * private packages.
 *
 * @internal
 */
export const makePublic = Effect.fn("Plan.makePublic")(function* (input: MakePublicInput) {
  const draft = yield* Draft.Draft;
  const repo = yield* Packages.current;
  const { member: target, folder } = yield* findInPackages(repo, input.name);
  const dir = target.dir;
  if (!Packages.isPrivate(target)) {
    return yield* new RepoError.RefusedAlreadyPublic({ dir: dir });
  }
  const { scope, toRecord } = yield* resolvePublicScope(repo, input.scope);
  yield* ensurePublishable(repo, target);
  // Found by its name, so this is it.
  const from: string = input.name;
  const to = `${scope}/${from.split("/").pop() ?? folder}`;

  if (toRecord !== undefined) {
    yield* recordSettings(toRecord);
  }
  const { sources } = yield* Members.Members;
  for (const file of yield* sources) {
    const contents = yield* draft.readFileString(file);
    const renamed = Rename.inText(contents, from, to);
    if (renamed !== contents) {
      yield* draft.writeFileString(file, renamed);
    }
  }
  yield* publish(dir);
  return { from, to } satisfies MakePublic;
});

/**
 * The input to `create`.
 *
 * @internal
 */
export interface CreateInput {
  /** The template to copy. */
  readonly template: Template.Template;
  /** The new package's name: its directory under `packages/`, and the scope it was given in, if any. */
  readonly name: Model.NewPackageName;
  /** Whether the new package is published to npm. */
  readonly visibility: Model.Visibility;
  /** Names a scope for a repo that has none yet, which is then recorded in its settings. */
  readonly scope?: Settings.Scope | undefined;
}

/**
 * Plans copying a template to `packages/<name>`.
 *
 * **Details**
 *
 * The copy repoints the template's own package name at the new one, and its
 * tsconfig `extends` at the new depth. A public package is named into the scope
 * as it is copied, then published exactly as `makePublic` would. It refuses a
 * directory that is already there, and a public package named outside the
 * public scope. A private package named in a scope of its own keeps it, and
 * the settings record nothing.
 *
 * @internal
 */
export const create = Effect.fn("Plan.create")(function* (input: CreateInput) {
  const { template, visibility } = input;
  const { name, scope: nameScope } = input.name;
  const draft = yield* Draft.Draft;
  const members = yield* Members.Members;
  const path = yield* Path.Path;
  const packagePath = path.join(members.root, Packages.PACKAGES_DIR, name);
  // A directory that is not a package in the Repo still blocks the copy.
  if (yield* draft.exists(packagePath)) {
    return yield* new RepoError.AlreadyExists({ dir: packagePath });
  }
  const repo = yield* Packages.current;
  const privateScope = SettingsBlock.privateScope(Members.settingsOf(repo.members));
  let resolved: ResolvedScope;
  if (visibility === "public") {
    resolved = yield* resolvePublicScope(repo, input.scope);
    // Every public package is in the public scope: `check` reports any other.
    if (nameScope !== undefined && nameScope !== resolved.scope) {
      return yield* new RepoError.OutsidePublicScope({
        given: nameScope,
        scope: resolved.scope,
        unscoped: name,
      });
    }
  } else if (nameScope === undefined || nameScope === privateScope) {
    resolved = resolvePrivateScope(repo);
  } else {
    // A private package may be named anywhere; nothing records the private scope it left.
    resolved = { scope: nameScope };
  }
  const packageName = `${resolved.scope}/${name}`;

  // The template's own package name is the string to repoint, so templates are
  // free to name themselves anything without the CLI knowing about it.
  const templateManifestPath = path.join(template.dir, "package.json");
  const templateManifest = template.files.get("package.json");
  if (templateManifest === undefined) {
    return yield* new RepoError.MissingName({ path: templateManifestPath });
  }
  const templateJson = yield* RepoError.decodeManifestText(templateManifest, templateManifestPath);
  const manifest = yield* Manifest.decode(templateJson, templateManifestPath);
  const templatePackageName = manifest.name;
  if (templatePackageName === undefined) {
    return yield* new RepoError.MissingName({ path: templateManifestPath });
  }
  if (visibility === "public") {
    yield* ensurePublishable(repo, { dir: packagePath, manifest });
  }

  yield* Template.copy({
    template,
    to: packagePath,
    transform: (file) =>
      Rename.hasExtension(file.path, Rename.TEMPLATE_EXTENSIONS)
        ? file.text.replaceAll(templatePackageName, packageName)
        : file.text,
  });
  if (template.files.has("tsconfig.json")) {
    yield* BuildConfig.retargetExtends({
      file: path.join(packagePath, "tsconfig.json"),
      fromDir: template.dir,
    });
  }
  if (resolved.toRecord !== undefined) {
    yield* recordSettings(resolved.toRecord);
  }
  if (visibility === "public") {
    yield* publish(packagePath);
  }
  return { packageName, packagePath } satisfies Create;
});

/**
 * The input to `remove`.
 *
 * @internal
 */
export interface RemoveInput {
  /** The package's `package.json` name. */
  readonly name: Model.PackageRef;
}

/**
 * Plans deleting `packages/<name>`, then syncing.
 *
 * **Details**
 *
 * It refuses a name no package in `packages/` has, and a package any member
 * still depends on.
 *
 * @internal
 */
export const remove = Effect.fn("Plan.remove")(function* (input: RemoveInput) {
  const draft = yield* Draft.Draft;
  const repo = yield* Packages.current;
  const { member: target } = yield* findInPackages(repo, input.name);
  const packagePath = target.dir;
  const packageName: string = input.name;
  const dependents = dependentsOf(repo, packageName);
  if (dependents.length > 0) {
    return yield* new RepoError.HasDependents({ packageName, dependents });
  }

  yield* draft.remove(packagePath);
  yield* sync();
  return {
    packageName,
    packagePath,
    wasPublic: !Packages.isPrivate(target),
  } satisfies Remove;
});

/**
 * The field `addDependency` writes a Repo dependency into: there is no
 * optional one, since a package in the Repo is never missing.
 *
 * @internal
 */
export type AddableField = Exclude<PackageJson.DependencyField, "optionalDependencies">;

/** The manifest was already as asked: nothing to do. */
const Unchanged = Schema.TaggedStruct("Unchanged", {});

/**
 * What `addDependency` does to the target's manifest, as Results report it too.
 *
 * @internal
 */
export const AddChange = Schema.Union([
  /** The dependency is new to the target. */
  Schema.TaggedStruct("Added", { field: PackageJson.DependencyField }),
  /** The dependency moved to `to` from the other fields that listed it. */
  Schema.TaggedStruct("Moved", {
    from: Schema.NonEmptyArray(PackageJson.DependencyField),
    to: PackageJson.DependencyField,
  }),
  Unchanged,
]).pipe(Schema.toTaggedUnion("_tag"));
/**
 * What `addDependency` does to the target's manifest.
 *
 * @internal
 */
export type AddChange = typeof AddChange.Type;

/**
 * What `removeDependency` does to the target's manifest, as Results report it too.
 *
 * @internal
 */
export const RemoveChange = Schema.Union([
  /** The dependency is gone from every field that listed it. */
  Schema.TaggedStruct("Removed", { fields: Schema.NonEmptyArray(PackageJson.DependencyField) }),
  Unchanged,
]).pipe(Schema.toTaggedUnion("_tag"));
/**
 * What `removeDependency` does to the target's manifest.
 *
 * @internal
 */
export type RemoveChange = typeof RemoveChange.Type;

/**
 * What both dependency planners say about the two parties: the package whose
 * manifest changes, and the dependency.
 *
 * @internal
 */
export interface DependencyParties {
  /** The package whose manifest changes. */
  readonly target: PackageTarget;
  /** Whether the target is published to npm. */
  readonly targetVisibility: Model.Visibility;
  /** The dependency's name. */
  readonly dependency: string;
}

/**
 * What `addDependency` decided.
 *
 * @internal
 */
export interface AddDependency extends DependencyParties {
  /** Whether the dependency is published to npm. */
  readonly dependencyVisibility: Model.Visibility;
  /** What changes in the target's manifest. */
  readonly change: AddChange;
}

/**
 * What `removeDependency` decided.
 *
 * @internal
 */
export interface RemoveDependency extends DependencyParties {
  /** What changes in the target's manifest. */
  readonly change: RemoveChange;
}

/**
 * The input to `addDependency`.
 *
 * @internal
 */
export interface AddDependencyInput {
  /** The package in `apps/` or `packages/` that gains the dependency. */
  readonly target: Model.PackageRef;
  /** The package in `packages/` it depends on. */
  readonly dependency: Model.PackageRef;
  /** The field to list it in. */
  readonly field: AddableField;
}

const visibilityOf = (member: Members.Member): Model.Visibility =>
  Packages.isPrivate(member) ? "private" : "public";

/** The entry from npm among `entries`, which neither planner touches. */
const npmEntryIn = (entries: ReturnType<typeof RepoDependencies.entriesFor>) =>
  entries.find(({ specifier }) => !Dependencies.isRepoSpecifier(specifier));

/** What both dependency planners say about the two parties. */
const partiesOf = (options: {
  readonly target: RepoDependencies.Candidate;
  readonly dependency: string;
}) => ({
  target: { packageName: options.target.name, packagePath: options.target.member.dir },
  targetVisibility: visibilityOf(options.target.member),
  dependency: options.dependency,
});

/**
 * Plans listing `dependency` as a Repo dependency of `target`, in `field`
 * alone, then syncing so build references follow.
 *
 * **Details**
 *
 * The entry is written with `workspace:*`, or `workspace:^` in
 * `peerDependencies`, where an exact version would make the consumer match it
 * exactly. One the target lists in another
 * field moves to `field`. One already in `field`, and only there, holds
 * nothing. It refuses:
 *
 * - a target that isn't a package in `apps/` or `packages/`, and a dependency
 *   that isn't one in `packages/`, with `UnknownPackage`, or `AppAsDependency`
 *   for an app;
 * - a package depending on itself, with `SelfDependency`;
 * - a dependency the target installs from npm, with `InstalledFromNpm`;
 * - a public target and a private dependency in a field its consumers install,
 *   with `PrivateDependency`;
 * - a cycle through `dependencies` and `peerDependencies`, with `DependencyCycle`.
 *
 * @internal
 */
export const addDependency = Effect.fn("Plan.addDependency")(function* (input: AddDependencyInput) {
  const { field } = input;
  const repo = yield* Packages.current;
  const target = yield* RepoDependencies.find({
    ...repo,
    side: "target",
    name: input.target,
  });
  // Before the lookup, so an app named as its own dependency is told so, not that apps can't be one.
  if (input.dependency === target.name) {
    return yield* new RepoError.SelfDependency({ packageName: target.name });
  }
  const dependency = yield* RepoDependencies.find({
    ...repo,
    side: "dependency",
    name: input.dependency,
  });
  const entries = RepoDependencies.entriesFor({
    manifest: target.member.manifest,
    name: dependency.name,
  });
  const npmEntry = npmEntryIn(entries);
  if (npmEntry !== undefined) {
    return yield* new RepoError.InstalledFromNpm({
      target: target.name,
      dependency: dependency.name,
      specifier: npmEntry.specifier,
      operation: "add",
    });
  }
  const parties = {
    ...partiesOf({ target, dependency: dependency.name }),
    dependencyVisibility: visibilityOf(dependency.member),
  };
  if (entries.length === 1 && entries[0]?.field === field) {
    return { ...parties, change: AddChange.cases.Unchanged.make({}) } satisfies AddDependency;
  }
  const consumersInstall = Dependencies.BUILD_DEPENDENCY_FIELDS.includes(field);
  if (
    consumersInstall &&
    parties.targetVisibility === "public" &&
    parties.dependencyVisibility === "private"
  ) {
    return yield* new RepoError.PrivateDependency({
      target: target.name,
      dependency: dependency.name,
    });
  }
  const cycle = consumersInstall
    ? RepoDependencies.cycleThrough({
        members: repo.members,
        target: target.name,
        dependency: dependency.name,
      })
    : undefined;
  if (cycle !== undefined) {
    return yield* new RepoError.DependencyCycle({ cycle });
  }

  yield* PackageJson.setDependency(
    Packages.manifestPath({ path: repo.path, member: target.member }),
    { name: dependency.name, field, specifier: RepoDependencies.specifierFor(field) },
  );
  yield* sync();
  const [first, ...rest] = entries.map((entry) => entry.field).filter((other) => other !== field);
  return {
    ...parties,
    change:
      first === undefined
        ? AddChange.cases.Added.make({ field })
        : AddChange.cases.Moved.make({ from: [first, ...rest], to: field }),
  } satisfies AddDependency;
});

/**
 * The input to `removeDependency`.
 *
 * @internal
 */
export interface RemoveDependencyInput {
  /** The package in `apps/` or `packages/` that loses the dependency. */
  readonly target: Model.PackageRef;
  /** The dependency's name, which no package in the Repo need have. */
  readonly dependency: Model.PackageRef;
}

/**
 * Plans removing `dependency` from every field of `target` that lists it as a
 * Repo dependency, then syncing so build references follow.
 *
 * **Details**
 *
 * Only the target is looked up: a dependency on a name no package in the Repo
 * has is removed like any other, which is how to act on the `check` finding
 * for one. One the target doesn't list holds nothing. It
 * refuses a target that isn't a package in `apps/` or `packages/`, with
 * `UnknownPackage`, and a dependency the target installs from npm, with
 * `InstalledFromNpm`.
 *
 * @internal
 */
export const removeDependency = Effect.fn("Plan.removeDependency")(function* (
  input: RemoveDependencyInput,
) {
  const repo = yield* Packages.current;
  const target = yield* RepoDependencies.find({
    ...repo,
    side: "target",
    name: input.target,
  });
  const dependencyName: string = input.dependency;
  const entries = RepoDependencies.entriesFor({
    manifest: target.member.manifest,
    name: dependencyName,
  });
  const npmEntry = npmEntryIn(entries);
  if (npmEntry !== undefined) {
    return yield* new RepoError.InstalledFromNpm({
      target: target.name,
      dependency: dependencyName,
      specifier: npmEntry.specifier,
      operation: "rm",
    });
  }
  const parties = partiesOf({ target, dependency: dependencyName });
  const [first, ...rest] = entries.map((entry) => entry.field);
  if (first === undefined) {
    return {
      ...parties,
      change: RemoveChange.cases.Unchanged.make({}),
    } satisfies RemoveDependency;
  }
  yield* PackageJson.removeDependency(
    Packages.manifestPath({ path: repo.path, member: target.member }),
    dependencyName,
  );
  yield* sync();
  return {
    ...parties,
    change: RemoveChange.cases.Removed.make({ fields: [first, ...rest] }),
  } satisfies RemoveDependency;
});
