import { Array as Arr, Effect, FileSystem, Option, Order, Path, String as Str, pipe } from "effect";
import type { PlatformError } from "effect";

import type { Looks } from "./looks.ts";
import { wayTo } from "./way.ts";
import type { Ground } from "./way.ts";

/** @hime5 vpa-lintframe.settled.files */
type FileServices = FileSystem.FileSystem | Path.Path;

/** @hime5 vpa-lintframe.settled.concurrency */
const CONCURRENCY = 64;

/** @hime5 vpa-lintframe.settled.since */
export interface Since {
  readonly root: string;
  readonly time: number;
}

/** @hime5 vpa-lintframe.settled.way-of */
type WayOf = (place: string) => readonly string[];

/** @hime5 vpa-lintframe.settled.settled */
type Settled = Effect.Effect<ReadonlySet<string>, never, FileServices>;

/** @internal */
export const isWrittenBefore = (time: number, { mtime }: FileSystem.File.Info): boolean =>
  Option.exists(mtime, (written) => written.getTime() < time);

const infoAt = (
  root: string,
  place: string,
): Effect.Effect<FileSystem.File.Info, PlatformError.PlatformError, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => {
      if (place === root) {
        return fs.stat(place);
      }
      return fs.lstat(place);
    }),
  );

const isYoung =
  ({ root, time }: Since) =>
  (place: string): Effect.Effect<boolean, never, FileSystem.FileSystem> =>
    infoAt(root, place).pipe(
      Effect.map((info) => !isWrittenBefore(time, info)),
      Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed(false)),
      Effect.tapError(Effect.logDebug),
      Effect.orElseSucceed(() => true),
    );

const youngAmong = Effect.fn(function* youngAmong(
  since: Since,
  places: readonly string[],
): Effect.fn.Return<ReadonlySet<string>, never, FileServices> {
  const path = yield* Path.Path;
  const depthOf = (place: string): number =>
    pipe(Str.split(place, path.sep), Arr.filter(Str.isNonEmpty), Arr.length);
  const byDepth = Map.groupBy(new Set(places), depthOf);
  const deepestFirst = pipe(
    Arr.fromIterable(byDepth),
    Arr.sortWith(([depth]) => depth, Order.flip(Order.Number)),
  );
  const found = yield* Effect.forEach(
    deepestFirst,
    ([, alike]) => Effect.filter(alike, isYoung(since), { concurrency: CONCURRENCY }),
    { concurrency: 1 },
  );
  return new Set(Arr.flatten(found));
});

const settledOn: (since: Since, paths: readonly string[], wayOf: WayOf) => Settled = Effect.fn(
  function* settledOn(since: Since, paths: readonly string[], wayOf: WayOf) {
    const path = yield* Path.Path;
    const ways = pipe(
      paths,
      Arr.map((given) => ({ given, way: wayOf(path.resolve(since.root, given)) })),
    );
    const young = yield* youngAmong(
      since,
      pipe(
        ways,
        Arr.flatMap(({ way }) => way),
      ),
    );
    return new Set(
      pipe(
        ways,
        Arr.filter(
          ({ way }) =>
            !pipe(
              way,
              Arr.some((place) => young.has(place)),
            ),
        ),
        Arr.map(({ given }) => given),
      ),
    );
  },
);

const settledFiles = (since: Since, files: readonly string[]): Settled =>
  Path.Path.pipe(
    Effect.flatMap((path) => settledOn(since, files, (place) => [place, path.dirname(place)])),
  );

const linkAt = (
  place: string,
): Effect.Effect<Option.Option<readonly [string, string]>, never, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readLink(place)),
    Effect.map((target) => [place, target] as const),
    Effect.tapError(Effect.logDebug),
    Effect.option,
  );

const followed = Effect.fn(function* follow(
  ground: Ground,
  places: readonly string[],
  asked: ReadonlySet<string>,
): Effect.fn.Return<Ground, never, FileSystem.FileSystem> {
  const wayOf = wayTo(ground);
  const met = pipe(
    places,
    Arr.flatMap(wayOf),
    Arr.dedupe,
    Arr.filter((place) => !asked.has(place)),
  );
  if (Arr.isReadonlyArrayEmpty(met)) {
    return ground;
  }
  const found = yield* Effect.forEach(met, linkAt, { concurrency: CONCURRENCY });
  const links = new Map([...ground.links, ...Arr.getSomes(found)]);
  return yield* followed({ ...ground, links }, places, new Set([...asked, ...met]));
});

const settledWays: (since: Since, looks: Looks) => Settled = Effect.fn(function* settledWays(
  since: Since,
  looks: Looks,
) {
  const path = yield* Path.Path;
  const seen = pipe(
    Arr.fromIterable(looks),
    Arr.map(([given, { target }]) => ({ place: path.resolve(since.root, given), target })),
  );
  const places = pipe(
    seen,
    Arr.map(({ place }) => place),
  );
  const links = new Map(
    pipe(
      seen,
      Arr.flatMap(({ place, target }) =>
        pipe(
          target,
          Option.map((to) => [place, to] as const),
          Option.toArray,
        ),
      ),
    ),
  );
  const ground = yield* followed({ path, root: since.root, links }, places, new Set(places));
  return yield* settledOn(since, Arr.fromIterable(looks.keys()), wayTo(ground));
});

/** @hime5 vpa-lintframe.settled.looked */
interface Looked {
  readonly looks: Looks;
  readonly read: ReadonlySet<string>;
}

/** @internal */
export const settledAmong: (since: Since, looked: Looked) => Settled = Effect.fn(
  function* settledAmong({ root, time }: Since, { looks, read }: Looked) {
    const path = yield* Path.Path;
    const since = { root: path.resolve(root), time };
    const toFollow = new Map(
      pipe(
        Arr.fromIterable(looks),
        Arr.filter(([given, { target }]) => read.has(given) || Option.isSome(target)),
      ),
    );
    const files = pipe(
      Arr.fromIterable(looks.keys()),
      Arr.filter((given) => !toFollow.has(given)),
    );
    const settledHere = yield* settledFiles(since, files);
    const settledElsewhere = yield* settledWays(since, toFollow);
    return settledHere.union(settledElsewhere);
  },
);
