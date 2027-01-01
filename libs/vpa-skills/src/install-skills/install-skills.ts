import { checksFailed } from "@r_masseater/vpa";
import { vpaCacheDirectory } from "@r_masseater/vpa/download";
import {
  Array as Arr,
  Effect,
  Option,
  Record as Rec,
  Result,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { RemoteSkillSourceSchema } from "#/settings.ts";
import type { Settings } from "#/settings.ts";

import type { DownloadServices } from "./download.ts";
import type { FillError } from "./fill.ts";
import { linkInto, readLinks, unlinkOthers } from "./link.ts";
import type { Link, LinkError } from "./link.ts";
import { resolveLocal } from "./local.ts";
import { resolveRemote } from "./source.ts";

type VpaError = ReturnType<typeof checksFailed>;

/**
 * @hime5 vpa-skills.install-skills.install-error
 * @internal
 */
export type InstallError = FillError | LinkError;

/**
 * @hime5 vpa-skills.install-skills.linked
 * @internal
 */
export interface Linked {
  readonly count: number;
  readonly failures: readonly InstallError[];
}

/** @hime5 vpa-skills.install-skills.entry */
type Entry = readonly [string, Settings[string]];

type CacheDirectory = ReturnType<typeof vpaCacheDirectory>;

const isRemote = Schema.is(RemoteSkillSourceSchema);

/** @hime5 vpa-skills.install-skills.local-prefix */
const LOCAL_PREFIX = "./";

/** @hime5 vpa-skills.install-skills.concurrency */
const CONCURRENCY = 4;

const linksOf =
  (root: string, cache: CacheDirectory) =>
  ([key, source]: Entry): Effect.Effect<readonly Link[], FillError, DownloadServices> => {
    const isLocal = Str.startsWith(LOCAL_PREFIX)(key);
    if (isRemote(source)) {
      if (isLocal) {
        return Effect.fail(
          checksFailed(
            `vite.config "skills": ${key} is a folder in this repository and takes no commit`,
          ),
        );
      }
      return cache.pipe(
        Effect.flatMap((directory) => resolveRemote(directory)({ repository: key, source })),
      );
    }
    if (!isLocal) {
      return Effect.fail(checksFailed(`vite.config "skills": ${key} needs a commit`));
    }
    return resolveLocal(root)({ directory: key, skills: source.skills });
  };

const isSameMessage = (one: InstallError, other: InstallError): boolean =>
  one.message === other.message;

const onlyOne = ([name, links]: readonly [string, Arr.NonEmptyReadonlyArray<Link>]): Result.Result<
  Link,
  VpaError
> => {
  const [link, ...others] = links;
  if (Arr.isReadonlyArrayEmpty(others)) {
    return Result.succeed(link);
  }
  const sources = pipe(
    links,
    Arr.map(({ source }) => source),
    Arr.join(", "),
  );
  return Result.fail(checksFailed(`More than one source provides ${name} (${sources})`));
};

/** @internal */
export const linkSkills = (
  root: string,
  settings: Settings,
): Effect.Effect<Linked, InstallError, DownloadServices> =>
  Effect.gen(function* link() {
    const cache = yield* Effect.cached(vpaCacheDirectory("skills"));
    const [found, unresolved] = yield* Effect.partition(
      Rec.toEntries(settings),
      linksOf(root, cache),
      { concurrency: CONCURRENCY },
    );
    const [links, clashes] = pipe(
      Arr.flatten(found),
      Arr.groupBy(({ name }) => name),
      Rec.toEntries,
      Arr.partition(onlyOne),
    );
    const before = yield* readLinks(root);
    const [linked, refused] = yield* Effect.partition(links, linkInto(before), { concurrency: 1 });
    const failures = [...Arr.dedupeWith(unresolved, isSameMessage), ...clashes, ...refused];
    if (Arr.isReadonlyArrayEmpty(failures)) {
      const cached = yield* Effect.option(cache);
      yield* unlinkOthers(before, [root, ...Option.toArray(cached)], links);
    }
    return { count: linked.length, failures };
  });
