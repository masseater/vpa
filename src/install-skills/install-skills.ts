import {
  Array as Arr,
  Effect,
  Option,
  Path,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { FileSystem, PlatformError } from "effect";
import type { HttpClient } from "effect/http";
import type { ChildProcessSpawner } from "effect/process";

import { RemoteSkillSourceSchema, SkillsSectionSchema } from "#/config/index.ts";
import { checksFailed } from "#/errors.ts";
import type { VpToolsError } from "#/errors.ts";
import { loadViteConfig } from "#/vite-config/index.ts";

import { skillCacheDirectory } from "./cache.ts";
import { linkSkills } from "./link.ts";
import type { Link } from "./link.ts";
import { resolveLocal } from "./local.ts";
import { resolveSource } from "./source.ts";
import type { Resolved } from "./source.ts";

/**
 * Effect services that installing skills needs to read the config, download remote sources, run git
 * and create links.
 * @internal
 */
export type InstallServices =
  | FileSystem.FileSystem
  | Path.Path
  | HttpClient.HttpClient
  | ChildProcessSpawner.ChildProcessSpawner;

/**
 * Failures that installing skills can end with: an invalid config or source, or a file system
 * error.
 * @internal
 */
export type InstallError = VpToolsError | PlatformError.PlatformError;

/** Decoded skills section of vite.config, mapping each source to the skills taken from it. */
type Section = typeof SkillsSectionSchema.Type;

/** One source of the skills section together with its settings. */
type Entry = readonly [string, Section[string]];

/**
 * Tells a skill source pinned to a commit of another repository from a folder in this repository.
 */
const isRemote = Schema.is(RemoteSkillSourceSchema);

/**
 * Prefix that marks a skills source key as a folder of this repository rather than a remote
 * repository.
 * @hime5 vite-plus-adopt.install-skills.local-prefix
 */
const LOCAL_PREFIX = "./";

/**
 * Largest number of sources that may provide a skill of one name before installation reports a
 * clash.
 * @hime5 vite-plus-adopt.install-skills.single-provider
 */
const SINGLE = 1;

/**
 * Validates the skills section of vite.config, rejecting unknown keys, and reports a failure as a
 * check error.
 */
const decodeSection = (raw: unknown): Effect.Effect<Section, VpToolsError> =>
  Schema.decodeUnknownEffect(SkillsSectionSchema)(raw, { onExcessProperty: "error" }).pipe(
    Effect.mapError((failure) => checksFailed(`vite.config "skills": ${failure.message}`)),
  );

/**
 * Skill link that also remembers which source repository provides it, so clashes can name their
 * sources.
 */
interface Named extends Link {
  readonly repository: string;
}

/**
 * Lists the links to create for every skill a resolved source provides, tagged with that source.
 */
const namedLinks =
  (path: Path.Path) =>
  ({ repository, names, directory }: Resolved): readonly Named[] =>
    pipe(
      names,
      Arr.map((name) => ({ name, repository, target: path.join(directory, name) })),
    );

/**
 * Formats a skill name provided by several sources, listing those sources, for the clash error
 * message.
 */
const describeClash = ([name, group]: readonly [string, readonly Named[]]): string =>
  `${name} (${Arr.join(
    pipe(
      group,
      Arr.map(({ repository }) => repository),
    ),
    ", ",
  )})`;

/**
 * Collects the links of all resolved sources and fails when two sources provide a skill of the same
 * name.
 */
const linksOf = (
  resolved: readonly Resolved[],
): Effect.Effect<readonly Link[], VpToolsError, Path.Path> =>
  Effect.gen(function* collectLinks() {
    const path = yield* Path.Path;
    const links = pipe(resolved, Arr.flatMap(namedLinks(path)));
    const clashes = pipe(
      links,
      Arr.groupBy(({ name }) => name),
      Rec.filter((group) => group.length > SINGLE),
      Rec.toEntries,
      Arr.map(describeClash),
    );
    if (Arr.isReadonlyArrayNonEmpty(clashes)) {
      return yield* checksFailed(`More than one source provides ${Arr.join(clashes, "; ")}`);
    }
    return pipe(
      links,
      Arr.map(({ name, target }): Link => ({ name, target })),
    );
  });

/**
 * Resolves one skills source into a folder of skills, fetching a remote repository at its commit or
 * reading a local folder, and rejects a key whose form does not match its settings.
 */
const resolveEntry =
  (root: string, cache: string) =>
  ([key, source]: Entry): Effect.Effect<Resolved, InstallError, InstallServices> => {
    const local = Str.startsWith(LOCAL_PREFIX)(key);
    if (isRemote(source)) {
      if (local) {
        return Effect.fail(
          checksFailed(
            `vite.config "skills": ${key} is a folder in this repository and takes no commit`,
          ),
        );
      }
      return resolveSource(cache)({ repository: key, source });
    }
    if (!local) {
      return Effect.fail(checksFailed(`vite.config "skills": ${key} needs a commit`));
    }
    return resolveLocal(root)({ directory: key, skills: source.skills });
  };

/**
 * Links the skills declared in vite.config into the repository and returns how many were linked, or
 * nothing when the config declares no skills.
 * @internal
 */
export const installSkills = (
  root: string,
): Effect.Effect<Option.Option<number>, InstallError, InstallServices> =>
  Effect.gen(function* install() {
    const config = yield* loadViteConfig(root);
    const raw = Option.fromNullishOr(config.skills);
    if (Option.isNone(raw)) {
      return Option.none();
    }
    const section = yield* decodeSection(raw.value);
    const cache = yield* skillCacheDirectory;
    const resolved = yield* Effect.forEach(Rec.toEntries(section), resolveEntry(root, cache), {
      concurrency: "unbounded",
    });
    const links = yield* linksOf(resolved);
    yield* linkSkills(root)(links);
    return Option.some(links.length);
  });
