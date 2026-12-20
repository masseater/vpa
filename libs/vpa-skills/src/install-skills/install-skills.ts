import { checksFailed } from "@r_masseater/vpa";
import type { VpaError } from "@r_masseater/vpa";
import { Array as Arr, Effect, Path, Record as Rec, Schema, String as Str, pipe } from "effect";
import type { FileSystem, PlatformError } from "effect";
import type { HttpClient } from "effect/http";
import type { ChildProcessSpawner } from "effect/process";

import { RemoteSkillSourceSchema } from "#/settings.ts";
import type { Settings } from "#/settings.ts";

import { skillCacheDirectory } from "./cache.ts";
import { linkSkills } from "./link.ts";
import type { Link } from "./link.ts";
import { resolveLocal } from "./local.ts";
import { resolveSource } from "./source.ts";
import type { Resolved } from "./source.ts";

/**
 * @hime5 vpa-skills.install-skills.install-services
 * @internal
 */
export type InstallServices =
  | FileSystem.FileSystem
  | Path.Path
  | HttpClient.HttpClient
  | ChildProcessSpawner.ChildProcessSpawner;

/**
 * @hime5 vpa-skills.install-skills.install-error
 * @internal
 */
export type InstallError = VpaError | PlatformError.PlatformError;

type Section = Settings;

/** @hime5 vpa-skills.install-skills.entry */
type Entry = readonly [string, Section[string]];

const isRemote = Schema.is(RemoteSkillSourceSchema);

/** @hime5 vpa-skills.install-skills.local-prefix */
const LOCAL_PREFIX = "./";

/** @hime5 vpa-skills.install-skills.single-provider */
const SINGLE = 1;

/** @hime5 vpa-skills.install-skills.named */
interface Named extends Link {
  readonly repository: string;
}

const namedLinks =
  (path: Path.Path) =>
  ({ repository, names, directory }: Resolved): readonly Named[] =>
    pipe(
      names,
      Arr.map((name) => ({ name, repository, target: path.join(directory, name) })),
    );

const describeClash = ([name, group]: readonly [string, readonly Named[]]): string =>
  `${name} (${Arr.join(
    pipe(
      group,
      Arr.map(({ repository }) => repository),
    ),
    ", ",
  )})`;

const linksOf = (
  resolved: readonly Resolved[],
): Effect.Effect<readonly Link[], VpaError, Path.Path> =>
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

/** @internal */
export const installSkills = (
  root: string,
  section: Section,
): Effect.Effect<number, InstallError, InstallServices> =>
  Effect.gen(function* install() {
    const cache = yield* skillCacheDirectory;
    const resolved = yield* Effect.forEach(Rec.toEntries(section), resolveEntry(root, cache), {
      concurrency: "unbounded",
    });
    const links = yield* linksOf(resolved);
    yield* linkSkills(root)(links);
    return links.length;
  });
