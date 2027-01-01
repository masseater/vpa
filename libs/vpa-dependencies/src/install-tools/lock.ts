import { reasonOf, toJson } from "@r_masseater/quinvaro";
import { checksFailed } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Order,
  Path,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError } from "effect";

import { Sha256 } from "#/settings.ts";

import { replaceFile } from "./replace-file.ts";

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

const isMissing = ({ reason }: PlatformError.PlatformError): boolean =>
  Predicate.isTagged(reason, "NotFound");

const unusable = (cause: unknown): VpaError =>
  checksFailed(
    `${LOCK_FILE} cannot be read, so its pins can be neither checked nor changed; resolve its conflict or restore it from Git: ${reasonOf(cause)}`,
  );

/** @internal */
export const readLock = (
  root: string,
): Effect.Effect<Lock, VpaError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const text = yield* fs
      .readFileString(path.join(root, LOCK_FILE))
      .pipe(Effect.catchIf(isMissing, () => Effect.succeed("{}")));
    return yield* Schema.decodeEffect(LockFile)(text);
  }).pipe(Effect.mapError(unusable));

const withoutPins = (lock: Lock, replaced: Lock): Lock =>
  pipe(
    lock,
    Rec.filter((sha256, url) => !Option.contains(sha256)(Rec.get(replaced, url))),
  );

const writeLock = (
  root: string,
  lock: Lock,
): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* write() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const file = path.join(root, LOCK_FILE);
    if (Rec.isEmptyReadonlyRecord(lock)) {
      return yield* fs.remove(file, { force: true });
    }
    return yield* replaceFile(file, render(lock));
  });

/** @internal */
export const changeLock =
  (root: string) =>
  ({
    pins,
    replaced,
  }: Change): Effect.Effect<
    void,
    PlatformError.PlatformError | VpaError,
    FileSystem.FileSystem | Path.Path
  > =>
    Effect.gen(function* change() {
      if (Rec.isEmptyReadonlyRecord(pins) && Rec.isEmptyReadonlyRecord(replaced)) {
        return;
      }
      const lock = yield* readLock(root);
      const next = { ...pins, ...withoutPins(lock, replaced) };
      if (render(next) !== render(lock)) {
        yield* writeLock(root, next);
      }
    });
