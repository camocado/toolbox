/**
 * The planners: what each command that changes packages does to the Repo.
 *
 * A planner reads the Repo through `Members` and holds what carries the
 * operation out in CliKit's Draft, for its command to commit. What it returns
 * is what it decided, such as the new package's name. Every refusal happens
 * before it holds anything, so a commit only fails when the disk or a tool does.
 *
 * Each ends with the rules in `PackageRules`, whose fixes it holds too, so it
 * leaves nothing for `pkg check` to fix; `create` of a private package does so
 * in that package alone.
 *
 * Paths are absolute inside, under the Repo's real root, and relative only
 * at the edges: in text written into config files (relative, with `/`), and in
 * messages shown to people (relative to the root). Planners take the platform's
 * `Path` service from context, the same one the disk work uses.
 */
import * as Array from "effect/Array";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Draft from "@camocado/clikit/Draft";
import * as DependencyGraph from "@camocado/clikit/repo/DependencyGraph";
import * as PackageJson from "@camocado/clikit/repo/PackageJson";
import * as WorkspacePattern from "@camocado/clikit/repo/WorkspacePattern";
import * as Members from "./Members.ts";
import * as Rename from "./internal/rename.ts";
import type * as Model from "./Model.ts";
import * as RepoError from "./RepoError.ts";
import * as Settings from "./Settings.ts";
import * as CliBuild from "./internal/cliBuild.ts";
import * as Dependencies from "./internal/dependencies.ts";
import * as NewPackage from "./internal/newPackage.ts";
import * as Paths from "./internal/paths.ts";
import * as PackageRules from "./PackageRules.ts";
import * as Packages from "./Packages.ts";
import * as RepoDependencies from "./internal/repoDependencies.ts";
import * as Starters from "./Starters.ts";
import repokitManifest from "../../package.json" with { type: "json" };

/**
 * The package a command creates or removes, as Results report it too.
 */
export const PackageTarget = Schema.Struct({
  /** The package's name, scope included. */
  packageName: Schema.String,
  /** Absolute. */
  packagePath: Schema.String,
});
/**
 * The package a command creates or removes, as Results report it too.
 */
export interface PackageTarget extends Schema.Schema.Type<typeof PackageTarget> {}

/**
 * What `create` decided: the package it creates.
 */
export interface Create extends PackageTarget {}

/**
 * What `makePublic` decided: the package's name before and after the rename.
 */
export interface MakePublic {
  /** The package's name before, in the private scope. */
  readonly from: string;
  /** The package's name after, in the public scope. */
  readonly to: string;
  /** What it is, which decides how it builds. */
  readonly kind: Packages.Kind;
}

/**
 * What `remove` decided: the package it removes.
 */
export interface Remove extends PackageTarget {
  /** A public package may also be on npm, which removing it here leaves untouched. */
  readonly wasPublic: boolean;
  /** Whether the root listed it to link its command, an entry that goes with it. */
  readonly unlinked: boolean;
}

const dependentsOf = Effect.fnUntraced(function* ({ members }: Packages.Current, name: string) {
  const graph = DependencyGraph.make(members, {
    where: (dependency) =>
      PackageJson.isRepoDependency(dependency) || Dependencies.isOnDisk(dependency.specifier),
  });
  const dependents = DependencyGraph.dependents(graph, name);
  return yield* Effect.forEach(
    dependents,
    ({ package: { dir }, dependency: { field } }) =>
      Effect.map(Packages.manifestPath({ dir }), (path) => ({ path, field })),
    { concurrency: 1 },
  );
});

/** The managed package a person named by its `package.json` name. */
const findManaged = Effect.fnUntraced(function* (repo: Packages.Current, input: Model.PackageRef) {
  return yield* Packages.find({ ...Packages.managed(repo), input });
});

/** Refuse a member that would publish against an app or a private package. */
const ensurePublishable = (
  { members }: Packages.Current,
  member: Pick<Members.Member, "dir" | "manifest">,
) => {
  const byName = new Map(members.map((m) => [m.manifest.name, m]));
  const inRepo = Dependencies.builtAgainst({ manifest: member.manifest, byName });
  const apps = inRepo.filter(({ dependency }) => Packages.isApp(dependency));
  // First, since making an app public is no way out.
  if (apps.length > 0) {
    return Effect.fail(
      RepoError.DependsOnApp.make({
        dir: member.dir.absolute,
        dependencies: apps.map(({ name }) => name),
      }),
    );
  }
  // The rules move a public CLI's `dependencies` to its devDependencies, for its bundle to hold.
  const isBundled = (field: PackageJson.DependencyField) =>
    field === "dependencies" && Packages.kindOf(member) === "cli";
  const privateDeps = inRepo
    .filter(({ field, dependency }) => Packages.isPrivate(dependency) && !isBundled(field))
    .map(({ name }) => name);
  return privateDeps.length > 0
    ? Effect.fail(
        RepoError.DependsOnPrivate.make({
          dir: member.dir.absolute,
          dependencies: privateDeps,
        }),
      )
    : Effect.void;
};

/**
 * The step `pkg add --public` and `pkg make-public` share: drop `private` from
 * the member's manifest, then sync so it gains everything a public package
 * carries.
 */
const publish = Effect.fnUntraced(function* (dir: string) {
  const path = yield* Path.Path;
  yield* PackageJson.edit(path.join(dir, "package.json"), ({ private: _private, ...json }) => json);
  yield* PackageRules.sync({ created: dir });
});

/**
 * The input to `makePublic`.
 */
export interface MakePublicInput {
  /** The package's `package.json` name. */
  readonly name: Model.PackageRef;
}

/**
 * Plans making a package public.
 *
 * **Details**
 *
 * It renames the package into the Repo's public scope in every text file git
 * keeps, its manifest included, but for pnpm's lockfile and the skill folders,
 * then drops `private`, and syncs. It refuses a name no managed package has, a
 * package that is already public, one whose name has no scope, one that
 * depends on an app, or on private packages its consumers would install, and
 * one whose name in the public scope another package has.
 */
export const makePublic = Effect.fn("Plan.makePublic")(function* (input: MakePublicInput) {
  const repo = yield* Packages.current;
  const target = yield* findManaged(repo, input.name);
  const dir = target.dir.absolute;
  if (!Packages.isPrivate(target)) {
    return yield* RepoError.RefusedAlreadyPublic.make({ dir });
  }
  const { privateScope, publicScope } = yield* Settings.Current;
  // Found by its name, so this is it.
  const from: string = input.name;
  if (!PackageJson.isScoped(from)) {
    return yield* RepoError.NameWithoutScope.make({ packageName: from, privateScope });
  }
  yield* ensurePublishable(repo, target);
  const to = `${publicScope}/${PackageJson.splitName(from).unscoped}`;
  const taken = repo.members.find(({ manifest }) => manifest.name === to);
  if (taken !== undefined) {
    return yield* RepoError.NameTaken.make({ packageName: to, dir: taken.dir.absolute });
  }

  yield* Rename.inTextFiles({ from, to });
  yield* publish(dir);
  return { from, to, kind: Packages.kindOf(target) } satisfies MakePublic;
});

/**
 * The input to `create`.
 */
export interface CreateInput {
  /** What the new package is. */
  readonly kind: Model.NewKind;
  /** The source and tests it starts with: the Starter for `kind`. */
  readonly starter: Starters.Starter;
  /** The folder to create it in, from the root, such as `packages`. */
  readonly dir: string;
  /** The new package's name: its directory in `dir`, and the scope it was given in, if any. */
  readonly name: Model.NewPackageName;
  /** Whether the new package is published to npm. */
  readonly visibility: Model.Visibility;
  /** Whether the root lists it in its devDependencies, so pnpm links its command. */
  readonly link: boolean;
}

/**
 * Plans a new package: its config and README, generated from its name, kind
 * and visibility, and the source and tests its kind starts with.
 *
 * **Details**
 *
 * Every file is written by itself, so a dry run lists each. The Starter's
 * placeholder names are replaced by the package's. The rules of `pkg check` then
 * write the fields they hold a package to: a private package's in the new
 * package alone, while a public one is named into the scope and published
 * exactly as `makePublic` would. It refuses a directory that is already there,
 * one a Workspace pattern keeps out of the Repo, a name another package has, and one given in a scope other than the one its
 * visibility gives it. With `link`, the root's manifest lists it too.
 */
export const create = Effect.fn("Plan.create")(function* (input: CreateInput) {
  const { kind, starter, visibility, link } = input;
  const { name } = input.name;
  const draft = yield* Draft.Draft;
  const { root, dirOf, patterns } = yield* Members.Members;
  const path = yield* Path.Path;
  const packagePath = path.join(root, input.dir, name);
  // A directory that is not a package in the Repo still blocks it.
  if (yield* draft.exists(packagePath)) {
    return yield* RepoError.AlreadyExists.make({ dir: packagePath });
  }
  const dir = dirOf(packagePath);
  const excluding = WorkspacePattern.excluding({ patterns: yield* patterns, dir });
  if (Option.isSome(excluding)) {
    return yield* RepoError.ExcludedDir.make({ dir: packagePath, pattern: excluding.value });
  }
  const settings = yield* Settings.Current;
  const packageName = yield* Packages.fullName({ name: input.name, visibility, settings });
  // In another folder, where the directory is free: `check` reports a shared name.
  const { members } = yield* Packages.current;
  const taken = members.find(({ manifest }) => manifest.name === packageName);
  if (taken !== undefined) {
    return yield* RepoError.NameTaken.make({ packageName, dir: taken.dir.absolute });
  }

  if (link) {
    const rootMember = members.find(({ kind: member }) => member === "root");
    const fromNpm = npmEntryIn(
      RepoDependencies.entriesFor({ manifest: rootMember?.manifest ?? {}, name: packageName }),
    );
    if (Option.isSome(fromNpm)) {
      return yield* RepoError.InstalledFromNpm.make({
        target: rootMember?.manifest.name ?? "the root",
        dependency: packageName,
        specifier: fromNpm.value.specifier,
        operation: "add",
      });
    }
  }

  const base = yield* Paths.toPosix(
    path.relative(packagePath, path.join(root, "tsconfig.base.json")),
  );
  const manifest = NewPackage.manifest({
    name: packageName,
    kind,
    clikit: CliBuild.clikitSpecifier(members),
  });
  const files = [
    ["package.json", jsonText(manifest)],
    ["tsconfig.json", jsonText(NewPackage.tsConfig({ base, kind }))],
    ["README.md", NewPackage.readme(packageName)],
    ...Starters.filesFor({ starter, packageName, command: name }),
  ] as const;
  for (const [file, text] of files) {
    yield* draft.writeFileString(path.join(packagePath, file), text);
  }
  if (link) {
    yield* PackageJson.setDependency(path.join(root, "package.json"), {
      name: packageName,
      field: "devDependencies",
      specifier: RepoDependencies.specifierFor("devDependencies"),
    });
  }
  yield* visibility === "public"
    ? publish(packagePath)
    : PackageRules.sync({ created: packagePath, alone: true });
  return { packageName, packagePath } satisfies Create;
});

/** A new config file's text. */
const jsonText = (json: object) => `${JSON.stringify(json, null, 2)}\n`;

/**
 * The input to `remove`.
 */
export interface RemoveInput {
  /** The package's `package.json` name. */
  readonly name: Model.PackageRef;
}

/**
 * Whether the root's devDependencies list `target` as `create` does to link its
 * command: a CLI from the Repo, not a version from npm. Never repokit, which a
 * Repo lists to run `rk`.
 */
const linksIn = ({ members }: Packages.Current, target: Members.Member) => {
  const { name } = target.manifest;
  const root = members.find(({ kind }) => kind === "root");
  return (
    name !== undefined &&
    name !== repokitManifest.name &&
    Packages.kindOf(target) === "cli" &&
    root !== undefined &&
    RepoDependencies.entriesFor({ manifest: root.manifest, name }).some(
      (entry) => entry.field === "devDependencies" && PackageJson.isRepoDependency(entry),
    )
  );
};

/**
 * Plans deleting a package, then syncing.
 *
 * **Details**
 *
 * It refuses a name no managed package has, and a package any member still
 * depends on, managed or not. A version from npm of the same name is no
 * dependent, and stays. The entry `create` adds to the root to link a CLI's
 * command goes with it.
 */
export const remove = Effect.fn("Plan.remove")(function* (input: RemoveInput) {
  const draft = yield* Draft.Draft;
  const repo = yield* Packages.current;
  const target = yield* findManaged(repo, input.name);
  const packagePath = target.dir.absolute;
  const packageName: string = input.name;
  const rootManifest = (yield* Path.Path).join(repo.root, "package.json");
  const links = linksIn(repo, target);
  const dependents = (yield* dependentsOf(repo, packageName)).filter(
    ({ path, field }) => !(links && path === rootManifest && field === "devDependencies"),
  );
  if (dependents.length > 0) {
    return yield* RepoError.HasDependents.make({ packageName, dependents });
  }

  yield* draft.remove(packagePath);
  if (links) {
    yield* PackageJson.removeDependency(rootManifest, packageName);
  }
  yield* PackageRules.sync();
  return {
    packageName,
    packagePath,
    wasPublic: !Packages.isPrivate(target),
    unlinked: links,
  } satisfies Remove;
});

/**
 * The field `addDependency` writes a Repo dependency into: there is no
 * optional one, since a package in the Repo is never missing.
 */
export type AddableField = Exclude<PackageJson.DependencyField, "optionalDependencies">;

/** The manifest was already as asked: nothing to do. */
const Unchanged = Schema.TaggedStruct("Unchanged", {});

/**
 * What `addDependency` does to the target's manifest, as Results report it too.
 */
export const AddChange = Schema.Union([
  /** The dependency is new to the target. */
  Schema.TaggedStruct("Added", { field: PackageJson.DependencyField }),
  /** The dependency moved to `to` from the other fields that listed it. */
  Schema.TaggedStruct("Moved", {
    /** The other fields that listed it. */
    from: Schema.NonEmptyArray(PackageJson.DependencyField),
    /** The field it is in now. */
    to: PackageJson.DependencyField,
  }),
  Unchanged,
]).pipe(Schema.toTaggedUnion("_tag"));
/**
 * What `addDependency` does to the target's manifest.
 */
export type AddChange = typeof AddChange.Type;

/**
 * What `removeDependency` does to the target's manifest, as Results report it too.
 */
export const RemoveChange = Schema.Union([
  /** The dependency is gone from every field that listed it. */
  Schema.TaggedStruct("Removed", { fields: Schema.NonEmptyArray(PackageJson.DependencyField) }),
  Unchanged,
]).pipe(Schema.toTaggedUnion("_tag"));
/**
 * What `removeDependency` does to the target's manifest.
 */
export type RemoveChange = typeof RemoveChange.Type;

/**
 * What both dependency planners say about the two parties: the package whose
 * manifest changes, and the dependency.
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
 */
export interface AddDependency extends DependencyParties {
  /** Whether the dependency is published to npm. */
  readonly dependencyVisibility: Model.Visibility;
  /** The field it is in now: the one asked for, or the target's default. */
  readonly field: AddableField;
  /** Whether the target's bundle holds it, as a public CLI's does: nobody installs it then. */
  readonly bundled: boolean;
  /** What changes in the target's manifest. */
  readonly change: AddChange;
}

/**
 * What `removeDependency` decided.
 */
export interface RemoveDependency extends DependencyParties {
  /** What changes in the target's manifest. */
  readonly change: RemoveChange;
}

/**
 * The input to `addDependency`.
 */
export interface AddDependencyInput {
  /** The managed package or app that gains the dependency. */
  readonly target: Model.PackageRef;
  /** The package it depends on, in any folder but `apps/`, with `exports` or `bin`. */
  readonly dependency: Model.PackageRef;
  /** The field to list it in, or `undefined` for the target's default. */
  readonly field: AddableField | undefined;
}

/** Whether a member is published. */
const visibilityOf = (member: Members.Member): Model.Visibility =>
  Packages.isPublic(member) ? "public" : "private";

/** The entry among `entries` that is from npm or the disk, no Repo dependency, which neither planner touches. */
const npmEntryIn = (entries: ReturnType<typeof RepoDependencies.entriesFor>) =>
  Array.findFirst(entries, (entry) => !PackageJson.isRepoDependency(entry));

/** What both dependency planners say about the two parties. */
const partiesOf = (options: {
  readonly target: RepoDependencies.Candidate;
  readonly dependency: string;
}) => ({
  target: { packageName: options.target.name, packagePath: options.target.member.dir.absolute },
  targetVisibility: visibilityOf(options.target.member),
  dependency: options.dependency,
});

/**
 * Plans listing `dependency` as a Repo dependency of `target`, in `field`
 * alone, then syncing so build references follow.
 *
 * **Details**
 *
 * With no `field`, it goes in `dependencies`, or in a public CLI's
 * `devDependencies`: its bundle holds what it depends on, so syncing leaves it
 * no `dependencies`.
 *
 * The entry is written with `workspace:*`, or `workspace:^` in
 * `peerDependencies`, where an exact version would make the consumer match it
 * exactly. One the target lists in another
 * field moves to `field`. One already in `field`, and only there, holds
 * nothing. It refuses:
 *
 * - a target that isn't a managed package or an app, and a dependency that
 *   isn't a package in the Repo, with `UnknownPackage`;
 * - a package depending on itself, with `SelfDependency`;
 * - an app as the dependency, with `AppDependency`;
 * - a dependency with neither `exports` nor `bin`, with `NothingToUse`;
 * - a dependency the target installs from npm, with `InstalledFromNpm`;
 * - a public target and a private dependency in a field its consumers install,
 *   with `PrivateDependency`;
 * - a cycle through `dependencies`, `devDependencies` and `peerDependencies`,
 *   whichever `field` is, with `DependencyCycle`.
 */
export const addDependency = Effect.fn("Plan.addDependency")(function* (input: AddDependencyInput) {
  const repo = yield* Packages.current;
  const target = yield* RepoDependencies.find({
    ...repo,
    side: "target",
    name: input.target,
  });
  // First, so a package with nothing to use is told this, not to add `exports` and try again.
  if (input.dependency === target.name) {
    return yield* RepoError.SelfDependency.make({ packageName: target.name });
  }
  const dependency = yield* RepoDependencies.find({
    ...repo,
    side: "dependency",
    name: input.dependency,
  });
  // Before `exports` and `bin` are looked for, which wouldn't make an app one.
  if (Packages.isApp(dependency.member)) {
    return yield* RepoError.AppDependency.make({ packageName: dependency.name });
  }
  if (!RepoDependencies.isUsable(dependency.member)) {
    return yield* RepoError.NothingToUse.make({ packageName: dependency.name });
  }
  const entries = RepoDependencies.entriesFor({
    manifest: target.member.manifest,
    name: dependency.name,
  });
  const npmEntry = npmEntryIn(entries);
  if (Option.isSome(npmEntry)) {
    return yield* RepoError.InstalledFromNpm.make({
      target: target.name,
      dependency: dependency.name,
      specifier: npmEntry.value.specifier,
      operation: "add",
    });
  }
  const field = input.field ?? RepoDependencies.defaultFieldOf(target.member);
  const parties = {
    ...partiesOf({ target, dependency: dependency.name }),
    dependencyVisibility: visibilityOf(dependency.member),
    field,
    bundled: field === "devDependencies" && Packages.isPublicCli(target.member),
  };
  if (entries.length === 1 && entries[0]?.field === field) {
    return { ...parties, change: AddChange.cases.Unchanged.make({}) } satisfies AddDependency;
  }
  if (
    Dependencies.BUILD_DEPENDENCY_FIELDS.includes(field) &&
    parties.targetVisibility === "public" &&
    parties.dependencyVisibility === "private"
  ) {
    return yield* RepoError.PrivateDependency.make({
      target: target.name,
      dependency: dependency.name,
    });
  }
  const cycle = RepoDependencies.cycleThrough({
    members: repo.members,
    target: target.name,
    dependency: dependency.name,
  });
  if (Option.isSome(cycle)) {
    return yield* RepoError.DependencyCycle.make({ cycle: cycle.value });
  }

  const manifest = yield* Packages.manifestPath(target.member);
  yield* PackageJson.setDependency(manifest, {
    name: dependency.name,
    field,
    specifier: RepoDependencies.specifierFor(field),
  });
  yield* PackageRules.sync();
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
 */
export interface RemoveDependencyInput {
  /** The managed package or app that loses the dependency. */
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
 * for one. One the target doesn't list holds nothing. It refuses a target that
 * isn't a managed package or an app, with `UnknownPackage`, and a dependency
 * the target installs from npm, with `InstalledFromNpm`.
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
  if (Option.isSome(npmEntry)) {
    return yield* RepoError.InstalledFromNpm.make({
      target: target.name,
      dependency: dependencyName,
      specifier: npmEntry.value.specifier,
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
  const manifest = yield* Packages.manifestPath(target.member);
  yield* PackageJson.removeDependency(manifest, dependencyName);
  yield* PackageRules.sync();
  return {
    ...parties,
    change: RemoveChange.cases.Removed.make({ fields: [first, ...rest] }),
  } satisfies RemoveDependency;
});
