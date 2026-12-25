import { Array as Arr, Effect, FileSystem, Formatter, Option, Path, pipe } from "effect";
import type { PlatformError } from "effect";

import type { Files } from "./cache.ts";
import { digestOfFile } from "./digest.ts";
import type { Listed } from "./listed.ts";

/** @hime5 vpa-lintframe.looks.concurrency */
const CONCURRENCY = 64;

/** @hime5 vpa-lintframe.looks.unlisted */
const UNLISTED = "unlisted";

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
  readonly mayBeLink: (path: string) => boolean;
}

const targetOf = (
  file: string,
): Effect.Effect<Option.Option<string>, never, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readLink(file)),
    Effect.option,
  );

const lookAt =
  ({ root, listed, mayBeLink }: Looking) =>
  (path: string): Effect.Effect<Look, PlatformError.PlatformError, Files> =>
    Effect.gen(function* look() {
      const paths = yield* Path.Path;
      const file = paths.resolve(root, path);
      const kind = pipe(
        listed.kindOf(path),
        Option.getOrElse(() => UNLISTED),
      );
      const target = yield* targetOf(file).pipe(
        Effect.when(Effect.sync(() => mayBeLink(path))),
        Effect.map(Option.flatten),
      );
      const seen = yield* digestOfFile(file);
      const lead = pipe(
        target,
        Option.map((to) => Formatter.format(to)),
        Option.toArray,
      );
      return { text: Arr.join([kind, seen, ...lead], " "), target };
    });

const looksAt = (looking: Looking, paths: Iterable<string>): Effect.Effect<Looks, never, Files> =>
  Effect.forEach(
    new Set(paths),
    (path) =>
      lookAt(looking)(path).pipe(
        Effect.map((look) => [path, look] as const),
        Effect.option,
      ),
    { concurrency: CONCURRENCY },
  ).pipe(Effect.map((looks) => new Map(Arr.getSomes(looks))));

/** @internal */
export const looksBefore = (
  repository: Repository,
  paths: Iterable<string>,
): ReturnType<typeof looksAt> =>
  looksAt(
    {
      ...repository,
      mayBeLink: (path) => !Option.contains(repository.listed.kindOf(path), "file"),
    },
    paths,
  );

/** @internal */
export const looksAfter = (
  repository: Repository,
  paths: Iterable<string>,
): ReturnType<typeof looksAt> => looksAt({ ...repository, mayBeLink: () => true }, paths);
