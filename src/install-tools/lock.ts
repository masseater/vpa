import { toJson } from "@r_masseater/node-repo/text";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Order,
  Path,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError } from "effect";

/**
 * Name of the file at the repository root that pins each tool asset URL to its SHA-256.
 * @internal
 * @hime5 vite-plus-adopt.lock.lock-file
 */
export const LOCK_FILE = "vpa-lock.json";

/**
 * Pinned checksums keyed by asset download URL.
 * @internal
 */
export type Lock = Readonly<Record<string, string>>;

/** A lowercase hex SHA-256 digest of 64 characters. */
const Sha256 = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/u));

/** Decodes lock file JSON text into its URL to checksum map. */
const LockFile = Schema.Record(Schema.String, Sha256).pipe(Schema.fromJsonString);

/** Sorts lock entries by URL so the written file is stable. */
const byUrl = Order.mapInput(Str.Order, ([url]: readonly [string, string]) => url);

/** One indented line of the lock file for a URL and its checksum. */
const entryLine = ([url, sha256]: readonly [string, string]): string =>
  `  ${toJson(url)}: ${toJson(sha256)}`;

/** Formats the lock as sorted JSON with one entry per line. */
const render = (lock: Lock): string =>
  pipe(
    Rec.toEntries(lock),
    Arr.sortBy(byUrl),
    Arr.map(entryLine),
    Arr.join(",\n"),
    (body) => `{\n${body}\n}\n`,
  );

/**
 * Reads the repository's lock, treating a missing or invalid file as empty.
 * @internal
 */
export const readLock = (
  root: string,
): Effect.Effect<Lock, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const text = yield* fs.readFileString(path.join(root, LOCK_FILE));
    return yield* Schema.decodeEffect(LockFile)(text);
  }).pipe(Effect.orElseSucceed((): Lock => ({})));

/**
 * Writes the lock to the repository root in its stable format.
 * @internal
 */
export const writeLock =
  (root: string) =>
  (
    lock: Lock,
  ): Effect.Effect<void, PlatformError.PlatformError, FileSystem.FileSystem | Path.Path> =>
    Effect.gen(function* write() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      yield* fs.writeFileString(path.join(root, LOCK_FILE), render(lock));
    });
