import { once } from "@r_masseater/node-repo/local-state";
import { reasonOf, toJson } from "@r_masseater/quinvaro";
import { checksFailed } from "@r_masseater/vpa";
import { replaceFile } from "@r_masseater/vpa/download";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Order,
  Path,
  Record as Rec,
  Schedule,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError } from "effect";

import { Sha256 } from "#/settings.ts";

type VpaError = ReturnType<typeof checksFailed>;

/**
 * @hime5 vpa-dependencies.lock.lock-file
 * @internal
 */
export const LOCK_FILE = "vpa-lock.json";

/**
 * @hime5 vpa-dependencies.lock.lock
 * @internal
 */
export type Lock = Readonly<Record<string, string>>;

/**
 * @hime5 vpa-dependencies.lock.change
 * @internal
 */
export interface Change {
  readonly pins: Lock;
  readonly replaced: Lock;
}

/** @hime5 vpa-dependencies.lock.until-claimed */
const UNTIL_CLAIMED = { schedule: Schedule.spaced("50 millis"), until: Option.isSome };

/** @hime5 vpa-dependencies.lock.lock-file-schema */
const LockFile = Schema.Record(Schema.String, Sha256).pipe(Schema.fromJsonString);

const byUrl = Order.mapInput(Str.Order, ([url]: readonly [string, string]) => url);

const entryLine = ([url, sha256]: readonly [string, string]): string =>
  `  ${toJson(url)}: ${toJson(sha256)}`;

const render = (lock: Lock): string =>
  pipe(
    Rec.toEntries(lock),
    Arr.sortBy(byUrl),
    Arr.map(entryLine),
    Arr.join(",\n"),
    (body) => `{\n${body}\n}\n`,
  );

const unusable = (cause: unknown): VpaError =>
  checksFailed(
    `${LOCK_FILE} cannot be read, so its pins can be neither checked nor changed; resolve its conflict or restore it from Git: ${reasonOf(cause)}`,
  );

/** @internal */
export const readLock: (
  root: string,
) => Effect.Effect<Lock, VpaError, FileSystem.FileSystem | Path.Path> = Effect.fn(
  function* readLock(root: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const text = yield* fs
      .readFileString(path.join(root, LOCK_FILE))
      .pipe(Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed("{}")));
    return yield* Schema.decodeEffect(LockFile)(text);
  },
  Effect.mapError(unusable),
);

const withoutPins = (lock: Lock, replaced: Lock): Lock =>
  pipe(
    lock,
    Rec.filter((sha256, url) => !Option.contains(sha256)(Rec.get(replaced, url))),
  );

const writeLock = Effect.fn(function* writeLock(
  root: string,
  lock: Lock,
): Effect.fn.Return<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const file = path.join(root, LOCK_FILE);
  if (Rec.isEmptyReadonlyRecord(lock)) {
    return yield* fs.remove(file, { force: true });
  }
  return yield* replaceFile(file, render(lock));
});

const alone = <Failure, Services>(
  root: string,
  work: Effect.Effect<void, Failure, Services>,
): Effect.Effect<
  void,
  Failure | PlatformError.PlatformError,
  FileSystem.FileSystem | Path.Path | Services
> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.realPath(root)),
    Effect.flatMap((place) =>
      once({ owner: "vpa", name: `${LOCK_FILE} of ${place}` }, work).pipe(
        Effect.repeat(UNTIL_CLAIMED),
      ),
    ),
    Effect.asVoid,
  );

/** @internal */
export const changeLock = (
  root: string,
): ((
  request: Change,
) => Effect.Effect<
  void,
  PlatformError.PlatformError | VpaError,
  FileSystem.FileSystem | Path.Path
>) =>
  Effect.fn(function* change({
    pins,
    replaced,
  }: Change): Effect.fn.Return<
    void,
    PlatformError.PlatformError | VpaError,
    FileSystem.FileSystem | Path.Path
  > {
    if (Rec.isEmptyReadonlyRecord(pins) && Rec.isEmptyReadonlyRecord(replaced)) {
      return;
    }
    const changing = Effect.gen(function* changing() {
      const lock = yield* readLock(root);
      const next = { ...pins, ...withoutPins(lock, replaced) };
      if (render(next) !== render(lock)) {
        yield* writeLock(root, next);
      }
    });
    yield* alone(root, changing);
  });
