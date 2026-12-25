import { checksFailed } from "@r_masseater/vpa";
import { vpaCacheDirectory } from "@r_masseater/vpa/download";
import { Array as Arr, Effect, Option, Record as Rec, Result, pipe } from "effect";

import type { Settings } from "#/settings.ts";

import type { DownloadServices } from "./download.ts";
import type { FillError } from "./fill.ts";
import { linkInto, readLinks, unlinkOthers } from "./link.ts";
import type { Link, LinkError } from "./link.ts";
import { resolveSource } from "./source.ts";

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

type CacheDirectory = ReturnType<typeof vpaCacheDirectory>;

/** @hime5 vpa-skills.install-skills.concurrency */
const CONCURRENCY = 4;

const linksFrom =
  (cache: CacheDirectory) =>
  ([repository, source]: readonly [string, Settings[string]]): Effect.Effect<
    readonly Link[],
    FillError,
    DownloadServices
  > =>
    cache.pipe(Effect.flatMap((directory) => resolveSource(directory)({ repository, source })));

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
    const [found, unresolved] = yield* Effect.partition(Rec.toEntries(settings), linksFrom(cache), {
      concurrency: CONCURRENCY,
    });
    const [links, clashes] = pipe(
      Arr.flatten(found),
      Arr.groupBy(({ name }) => name),
      Rec.toEntries,
      Arr.partition(onlyOne),
    );
    const before = yield* readLinks(root);
    const [linked, refused] = yield* Effect.partition(links, linkInto(before), { concurrency: 1 });
    const failures = [...unresolved, ...clashes, ...refused];
    const directory = yield* Effect.option(cache);
    if (Arr.isReadonlyArrayEmpty(failures) && Option.isSome(directory)) {
      yield* unlinkOthers(before, directory.value, links);
    }
    return { count: linked.length, failures };
  });
