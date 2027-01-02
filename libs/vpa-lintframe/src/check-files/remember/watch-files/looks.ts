import {
  Array as Arr,
  Effect,
  FileSystem,
  Formatter,
  Option,
  Path,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError } from "effect";
import type { Digest } from "effect/crypto";

import { digestOf, digestOfFile } from "./digest.ts";
import type { FileServices } from "./digest.ts";
import type { Listed } from "./listed.ts";
import { sharedDigests } from "./shared.ts";

/** @hime5 vpa-lintframe.looks.concurrency */
const CONCURRENCY = 64;

/** @hime5 vpa-lintframe.looks.unlisted */
const UNLISTED = "unlisted";

/** @hime5 vpa-lintframe.looks.absent */
const ABSENT = "absent";

/** @hime5 vpa-lintframe.looks.look */
export interface Look {
  readonly text: string;
  readonly target: Option.Option<string>;
}

/**
 * @hime5 vpa-lintframe.looks.looks
 * @internal
 */
export type Looks = ReadonlyMap<string, Look>;

/** @hime5 vpa-lintframe.looks.repository */
export interface Repository {
  readonly root: string;
  readonly listed: Listed;
}

/** @hime5 vpa-lintframe.looks.looking */
interface Looking extends Repository {
  readonly digests: ReadonlyMap<string, string>;
  readonly mayBeLink: (path: string) => boolean;
}

const targetOf = (
  file: string,
): Effect.Effect<Option.Option<string>, never, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readLink(file)),
    Effect.tapError(Effect.logDebug),
    Effect.option,
  );

/** @hime5 vpa-lintframe.looks.seen */
type Seen = Effect.Effect<string, PlatformError.PlatformError, FileServices>;

const namesIn = (folder: string): Seen =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readDirectoryEntries(folder)),
    Effect.map((entries) =>
      pipe(
        entries,
        Arr.map(({ name, type }) => `${name} ${type}`),
        Arr.sortBy(Str.Order),
        Arr.join("\0"),
      ),
    ),
    Effect.flatMap(digestOf),
    Effect.map((names) => `names ${names}`),
    Effect.catchReason("PlatformError", "BadResource", () => Effect.succeed(ABSENT)),
  );

const seenAt = (file: string): Seen =>
  Effect.catchReasons(digestOfFile(file), "PlatformError", {
    BadResource: () => namesIn(file),
    NotFound: () => Effect.succeed(ABSENT),
  });

const listingOf = (listed: Listed, path: string): Effect.Effect<string, never, Digest.Digest> =>
  Option.match(listed.kindOf(path), {
    onNone: () =>
      Option.match(listed.below(path), {
        onNone: () => Effect.succeed(UNLISTED),
        onSome: (below) => Effect.map(digestOf(below), (digest) => `below ${digest}`),
      }),
    onSome: (kind) => Effect.succeed(kind),
  });

const lookAt = ({
  root,
  listed,
  digests,
  mayBeLink,
}: Looking): ((path: string) => Effect.Effect<Look, PlatformError.PlatformError, FileServices>) =>
  Effect.fn(function* look(
    path: string,
  ): Effect.fn.Return<Look, PlatformError.PlatformError, FileServices> {
    const paths = yield* Path.Path;
    const file = paths.resolve(root, path);
    const listing = yield* listingOf(listed, path);
    const target = yield* targetOf(file).pipe(
      Effect.when(Effect.sync(() => mayBeLink(path))),
      Effect.map(Option.flatten),
    );
    const seen = yield* Option.match(Option.fromUndefinedOr(digests.get(path)), {
      onNone: () => seenAt(file),
      onSome: (digest): Seen => Effect.succeed(digest),
    });
    const lead = pipe(
      target,
      Option.map((to) => Formatter.format(to)),
      Option.toArray,
    );
    return { text: Arr.join([listing, seen, ...lead], " "), target };
  });

const looksAt = Effect.fn(function* looksAt(
  looking: Omit<Looking, "digests">,
  paths: Iterable<string>,
): Effect.fn.Return<Looks, never, FileServices> {
  const all = Arr.fromIterable(new Set(paths));
  const digests = yield* sharedDigests(looking.root, all);
  const look = lookAt({ ...looking, digests });
  const found = yield* Effect.forEach(
    all,
    (path) =>
      look(path).pipe(
        Effect.map((seen) => [path, seen] as const),
        Effect.tapError(Effect.logDebug),
        Effect.option,
      ),
    { concurrency: CONCURRENCY },
  );
  return new Map(Arr.getSomes(found));
});

/** @internal */
export const looksBefore = (
  repository: Repository,
  paths: Iterable<string>,
): ReturnType<typeof looksAt> =>
  looksAt(
    {
      ...repository,
      mayBeLink: (path) => !repository.listed.isFile(path),
    },
    paths,
  );

/** @internal */
export const looksAfter = (
  repository: Repository,
  paths: Iterable<string>,
): ReturnType<typeof looksAt> => looksAt({ ...repository, mayBeLink: () => true }, paths);
