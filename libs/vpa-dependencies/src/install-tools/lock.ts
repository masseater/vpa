import { reasonOf, toJson } from "@r_masseater/quinvaro";
import { checksFailed } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Order,
  Path,
  Predicate,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError } from "effect";

import { replaceFile } from "./replace-file.ts";

type VpaError = ReturnType<typeof checksFailed>;

/** @hime5 vpa-dependencies.lock.lock-file */
const LOCK_FILE = "vpa-lock.json";

/**
 * @hime5 vpa-dependencies.lock.lock
 * @internal
 */
export type Lock = Readonly<Record<string, string>>;

/** @hime5 vpa-dependencies.lock.sha256 */
const Sha256 = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/u));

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
    `${LOCK_FILE} cannot be read, so no download can be checked; resolve its conflict or restore it from Git: ${reasonOf(cause)}`,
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

/** @internal */
export const recordPins =
  (root: string) =>
  (
    pins: Lock,
  ): Effect.Effect<
    void,
    PlatformError.PlatformError | VpaError,
    FileSystem.FileSystem | Path.Path
  > =>
    Effect.gen(function* record() {
      if (Rec.isEmptyReadonlyRecord(pins)) {
        return;
      }
      const path = yield* Path.Path;
      const lock = yield* readLock(root);
      const merged = { ...pins, ...lock };
      if (Rec.size(merged) > Rec.size(lock)) {
        yield* replaceFile(path.join(root, LOCK_FILE), render(merged));
      }
    });
