import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { Array as Arr, Effect, FileSystem, Option, Path, Random, String as Str } from "effect";
import type { PlatformError } from "effect";
import { expect } from "vite-plus/test";

import { digestOfFile, digesting } from "./digest.ts";
import { sharedDigests } from "./shared.ts";

type Shared = Effect.Services<ReturnType<typeof sharedDigests>>;

/** @hime5 vpa-lintframe.test.shared.edit */
type Edit = (file: string) => Effect.Effect<void, PlatformError.PlatformError, Shared>;

/** @hime5 vpa-lintframe.test.shared.store */
const STORE = "node_modules/.cache/vpa-lintframe/digests-1";

/** @hime5 vpa-lintframe.test.shared.file-count */
const FILE_COUNT = 120;

/** @hime5 vpa-lintframe.test.shared.files */
const FILES = Arr.makeBy(FILE_COUNT, (index) => `file-${String(index)}.txt`);

/** @hime5 vpa-lintframe.test.shared.rounds */
const ROUNDS = 3;

/** @hime5 vpa-lintframe.test.shared.letters */
const LETTERS = ["a", "b", "c", "d"] as const;

/** @hime5 vpa-lintframe.test.shared.forged */
const FORGED = "0000000000000000000000000000000000000000000000000000000000000000";

const forgedIn = (text: string, digests: ReadonlyMap<string, string>): string =>
  Arr.reduce(Arr.fromIterable(digests.values()), text, (forged, digest) =>
    Str.replaceAll(forged, digest, FORGED),
  );

/** @hime5 vpa-lintframe.test.shared.settle */
const settle = Effect.sleep("2100 millis");

/** @hime5 vpa-lintframe.test.shared.letter */
const letter = Random.choice(LETTERS);

const untouched: Edit = () => Effect.void;

const rewritten: Edit = (file) =>
  Effect.gen(function* rewrite() {
    const fs = yield* FileSystem.FileSystem;
    const text = yield* letter;
    yield* fs.writeFileString(file, text);
  });

const rewrittenAtTheSameTime: Edit = (file) =>
  Effect.gen(function* rewrite() {
    const fs = yield* FileSystem.FileSystem;
    const { mtime } = yield* fs.stat(file);
    yield* rewritten(file);
    yield* Option.match(mtime, {
      onNone: () => Effect.void,
      onSome: (time) => fs.utimes(file, time, time),
    });
  });

const replaced: Edit = (file) =>
  Effect.gen(function* replace() {
    const fs = yield* FileSystem.FileSystem;
    const text = yield* letter;
    yield* fs.writeFileString(`${file}.new`, text);
    yield* fs.rename(`${file}.new`, file);
  });

const turnedIntoLink: Edit = (file) =>
  Effect.gen(function* link() {
    const fs = yield* FileSystem.FileSystem;
    const target = `${file}.target`;
    const text = yield* letter;
    yield* fs.writeFileString(target, text);
    yield* fs.remove(file);
    yield* fs.symlink(target, file);
  });

const removed: Edit = (file) =>
  Effect.gen(function* remove() {
    const fs = yield* FileSystem.FileSystem;
    yield* fs.remove(file, { force: true });
    yield* fs.remove(`${file}.target`, { force: true });
  });

/** @hime5 vpa-lintframe.test.shared.edits */
const EDITS: readonly Edit[] = [
  untouched,
  rewritten,
  rewrittenAtTheSameTime,
  replaced,
  turnedIntoLink,
  removed,
];

const editAll = (root: string): Effect.Effect<void, never, Shared> =>
  Effect.gen(function* edit() {
    const path = yield* Path.Path;
    yield* Effect.forEach(
      FILES,
      (file) =>
        Random.choice(EDITS).pipe(
          Effect.flatMap((change) => change(path.join(root, file))),
          Effect.ignore,
        ),
      { concurrency: 1, discard: true },
    );
  });

const readNow = (root: string): Effect.Effect<ReadonlyMap<string, string>, never, Shared> =>
  Effect.gen(function* read() {
    const path = yield* Path.Path;
    const digests = yield* Effect.forEach(
      FILES,
      (file) =>
        digestOfFile(path.join(root, file)).pipe(
          Effect.map((digest) => [file, digest] as const),
          Effect.option,
        ),
      { concurrency: 1 },
    );
    return new Map(Arr.getSomes(digests));
  }).pipe(digesting);

/** @hime5 vpa-lintframe.test.shared.written */
const written = Effect.gen(function* write() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped();
  yield* Effect.forEach(FILES, (file) => rewritten(path.join(root, file)), {
    concurrency: 1,
    discard: true,
  });
  const store = path.join(root, STORE);
  return { fs, root, store, directory: path.dirname(store) };
});

layer(nodeServices, { excludeTestServices: true })("digests shared by the linters", (it) => {
  it.effect("never gives a digest of what a file held before", () =>
    Effect.gen(function* never() {
      const { fs, root, store } = yield* written;
      yield* Effect.repeat(
        Effect.gen(function* round() {
          yield* settle;
          const settled = yield* sharedDigests(root, FILES);
          const expectedBefore = yield* readNow(root);
          yield* editAll(root);
          const edited = yield* Effect.all(
            [sharedDigests(root, FILES), sharedDigests(root, FILES)],
            {
              concurrency: "unbounded",
            },
          );
          const expected = yield* readNow(root);

          expect(settled).toStrictEqual(expectedBefore);
          expect(edited).toStrictEqual([expected, expected]);
        }),
        { times: ROUNDS },
      );
      const kept = yield* fs.exists(store);

      expect(kept).toBe(true);
    }).pipe(Effect.scoped),
  );

  it.effect("takes the digest of an unchanged file from what another run stored", () =>
    Effect.gen(function* takes() {
      const { fs, root, store, directory } = yield* written;
      yield* settle;
      const first = yield* sharedDigests(root, FILES);
      const text = yield* fs.readFileString(store);
      yield* fs.writeFileString(store, forgedIn(text, first));
      const digests = yield* sharedDigests(root, FILES);
      const left = yield* fs.readDirectory(directory);

      expect(new Set(digests.values())).toStrictEqual(new Set([FORGED]));
      expect(left).toStrictEqual(["digests-1"]);
    }).pipe(Effect.scoped),
  );
});

layer(nodeServices, { excludeTestServices: true })("what the linters store", (it) => {
  it.effect("reads the files again when the store is broken", () =>
    Effect.gen(function* broken() {
      const { fs, root, store } = yield* written;
      yield* settle;
      yield* sharedDigests(root, FILES);
      const text = yield* fs.readFileString(store);
      yield* fs.writeFileString(store, `broken${text}`);
      const digests = yield* sharedDigests(root, FILES);
      const expected = yield* readNow(root);

      expect(digests).toStrictEqual(expected);
    }).pipe(Effect.scoped),
  );

  it.effect("stores nothing about a file that was just written", () =>
    Effect.gen(function* stores() {
      const { fs, root, store } = yield* written;
      const digests = yield* sharedDigests(root, FILES);
      const isStored = yield* fs.exists(store);

      expect(digests.size).toBe(FILES.length);
      expect(isStored).toBe(false);
    }).pipe(Effect.scoped),
  );
});
