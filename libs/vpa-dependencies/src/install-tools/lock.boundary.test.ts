import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import {
  Array as Arr,
  ConfigProvider,
  Effect,
  FileSystem,
  Layer,
  Path,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";
import { TestClock } from "effect/testing";

import { changeLock, readLock } from "./lock.ts";
import type { Lock } from "./lock.ts";

/** @hime5 vpa-dependencies.test.lock.fixture-services */
type FixtureServices = FileSystem.FileSystem | Path.Path | Scope.Scope;

/** @hime5 vpa-dependencies.test.lock.lock-file */
const LOCK_FILE = "vpa-lock.json";

/** @hime5 vpa-dependencies.test.lock.digest-length */
const DIGEST_LENGTH = 64;

const digestOf = (digit: string): string => Str.repeat(DIGEST_LENGTH)(digit);

const lockOf = (...names: readonly string[]): string => {
  const lines = pipe(
    names,
    Arr.map((name) => `  "https://example.com/${name}": "${digestOf(name)}"`),
  );
  return `{\n${Arr.join(lines, ",\n")}\n}\n`;
};

/** @hime5 vpa-dependencies.test.lock.pin-of-b */
const PIN_OF_B = { "https://example.com/b": digestOf("b") };

/** @hime5 vpa-dependencies.test.lock.conflict */
const CONFLICT = `{
<<<<<<< ours
  "https://example.com/b": "${digestOf("b")}"
=======
  "https://example.com/c": "${digestOf("c")}"
>>>>>>> theirs
}
`;

const recordPins =
  (root: string) =>
  (pins: Lock): ReturnType<ReturnType<typeof changeLock>> =>
    changeLock(root)({ pins, replaced: {} });

const rootWith = Effect.fn(function* rootWith(text: string) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const directory = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-dependencies-" });
  yield* fs.writeFileString(path.join(directory, LOCK_FILE), text);
  return directory;
}, Effect.orDie);

const textIn = Effect.fn(function* textIn(
  root: string,
): Effect.fn.Return<string, never, FixtureServices> {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  return yield* fs.readFileString(path.join(root, LOCK_FILE)).pipe(Effect.orDie);
});

const messageFrom = <Value, Services>(
  effect: Effect.Effect<Value, { readonly message: string }, Services>,
): Effect.Effect<string, never, Services> =>
  effect.pipe(Effect.match({ onFailure: ({ message }) => message, onSuccess: () => "" }));

/** @hime5 vpa-dependencies.test.lock.adds-pins */
const addsPins = Effect.gen(function* addsPins() {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* rootWith(lockOf("b"));
  yield* recordPins(root)({
    "https://example.com/c": digestOf("c"),
    "https://example.com/b": digestOf("0"),
    "https://example.com/a": digestOf("a"),
  });
  const text = yield* textIn(root);
  strictEqual(text, lockOf("a", "b", "c"));
  const files = yield* fs.readDirectory(root);
  deepStrictEqual(files, [LOCK_FILE]);
});

/** @hime5 vpa-dependencies.test.lock.starts-a-lock */
const startsALock = Effect.gen(function* startsALock() {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-dependencies-" });
  const empty = yield* readLock(root);
  deepStrictEqual(empty, {});
  const pins = { "https://example.com/a": digestOf("a") };
  yield* recordPins(root)(pins);
  const lock = yield* readLock(root);
  deepStrictEqual(lock, pins);
});

/** @hime5 vpa-dependencies.test.lock.leaves-a-full-lock */
const leavesAFullLock = Effect.gen(function* leavesAFullLock() {
  const pins = { "https://example.com/a": digestOf("a") };
  const written = `{ "https://example.com/a":\n\n"${digestOf("a")}" }`;
  const root = yield* rootWith(written);
  yield* recordPins(root)(pins);
  const text = yield* textIn(root);
  strictEqual(text, written);
});

/** @hime5 vpa-dependencies.test.lock.drops-pins */
const dropsPins = Effect.gen(function* dropsPins() {
  const root = yield* rootWith(lockOf("b", "a"));
  const pins = { "https://example.com/c": digestOf("c") };
  yield* changeLock(root)({ pins, replaced: PIN_OF_B });
  const text = yield* textIn(root);
  strictEqual(text, lockOf("a", "c"));
});

/** @hime5 vpa-dependencies.test.lock.removes-an-empty-lock */
const removesAnEmptyLock = Effect.gen(function* removesAnEmptyLock() {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* rootWith(lockOf("b"));
  yield* changeLock(root)({ pins: {}, replaced: PIN_OF_B });
  const files = yield* fs.readDirectory(root);
  deepStrictEqual(files, []);
});

/** @hime5 vpa-dependencies.test.lock.agrees-on-the-removal */
const agreesOnTheRemoval = Effect.gen(function* agreesOnTheRemoval() {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* rootWith(lockOf("b"));
  const removedByAnother: FileSystem.FileSystem = {
    ...fs,
    readFileString: (file) => fs.readFileString(file).pipe(Effect.tap(() => fs.remove(file))),
  };
  yield* changeLock(root)({ pins: {}, replaced: PIN_OF_B }).pipe(
    Effect.provideService(FileSystem.FileSystem, removedByAnother),
  );
  const files = yield* fs.readDirectory(root);
  deepStrictEqual(files, []);
});

/** @hime5 vpa-dependencies.test.lock.keeps-pins-of-both */
const keepsPinsOfBoth = Effect.gen(function* keepsPinsOfBoth() {
  const fs = yield* FileSystem.FileSystem;
  const root = yield* rootWith(lockOf("b"));
  const slow: FileSystem.FileSystem = {
    ...fs,
    readFileString: (file) => fs.readFileString(file).pipe(Effect.tap(Effect.sleep("50 millis"))),
  };
  yield* Effect.forEach(
    ["a", "c", "d"],
    (name) => recordPins(root)({ [`https://example.com/${name}`]: digestOf(name) }),
    { concurrency: "unbounded" },
  ).pipe(Effect.provideService(FileSystem.FileSystem, slow), TestClock.withLive);
  const text = yield* textIn(root);
  strictEqual(text, lockOf("a", "b", "c", "d"));
});

/** @hime5 vpa-dependencies.test.lock.keeps-a-newer-pin */
const keepsANewerPin = Effect.gen(function* keepsANewerPin() {
  const root = yield* rootWith(lockOf("b"));
  const replaced = { "https://example.com/b": digestOf("0") };
  yield* changeLock(root)({ pins: {}, replaced });
  const text = yield* textIn(root);
  strictEqual(text, lockOf("b"));
});

/** @hime5 vpa-dependencies.test.lock.leaves-what-it-has-not */
const leavesALockWithoutThem = Effect.gen(function* leavesALockWithoutThem() {
  const written = `{ "https://example.com/a":\n\n"${digestOf("a")}" }`;
  const root = yield* rootWith(written);
  yield* changeLock(root)({ pins: {}, replaced: PIN_OF_B });
  const text = yield* textIn(root);
  strictEqual(text, written);
});

const refuses = Effect.fn(function* refuses(
  damaged: string,
): Effect.fn.Return<void, never, FixtureServices> {
  const root = yield* rootWith(damaged);
  const reading = yield* messageFrom(readLock(root));
  const record = recordPins(root)({ "https://example.com/a": digestOf("a") });
  const recording = yield* messageFrom(record);
  assertTrue(Str.includes("vpa-lock.json cannot be read")(reading));
  strictEqual(recording, reading);
  const text = yield* textIn(root);
  strictEqual(text, damaged);
});

/** @hime5 vpa-dependencies.test.lock.is-no-file */
const isNoFile = Effect.gen(function* isNoFile() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-dependencies-" });
  yield* fs.makeDirectory(path.join(root, LOCK_FILE));
  const reading = yield* messageFrom(readLock(root));
  assertTrue(Str.includes("vpa-lock.json cannot be read")(reading));
});

/** @hime5 vpa-dependencies.test.lock.own-cache */
const ownCache = FileSystem.FileSystem.pipe(
  Effect.flatMap((fs) => fs.makeTempDirectoryScoped({ prefix: "vpa-dependencies-" })),
  Effect.map((cache) => ConfigProvider.fromUnknown({ XDG_CACHE_HOME: cache })),
  ConfigProvider.layer,
  Layer.provideMerge(fixtureLayer),
);

layer(ownCache)("vpa-lock.json", (it) => {
  it.effect("gains new pins in the order of their URLs and keeps the pins it has", () => addsPins);

  it.effect("starts empty and is created with the first pin", () => startsALock);

  it.effect("is not written when it has every pin", () => leavesAFullLock);

  it.effect("loses the replaced pins and keeps the others", () => dropsPins);

  it.effect("keeps a pin whose sha256 changed since it was seen", () => keepsANewerPin);

  it.effect("is removed with its last pin", () => removesAnEmptyLock);

  it.effect("may be removed by another install before this one does it", () => agreesOnTheRemoval);

  it.effect("gains the pins of every install that runs at the same time", () => keepsPinsOfBoth);

  it.effect("is not written when it has none of the replaced pins", () => leavesALockWithoutThem);
});

layer(ownCache)("a vpa-lock.json that cannot be read", (it) => {
  it.effect("is refused and left alone with the marks of a merge conflict", () =>
    refuses(CONFLICT),
  );

  it.effect("is refused and left alone when it is cut short", () =>
    refuses('{\n  "https://example.com/b": "'),
  );

  it.effect("is refused when it is there and cannot be read", () => isNoFile);

  it.effect("is refused and left alone when a pin is no sha256", () =>
    refuses('{ "https://example.com/b": "sha256:00" }'),
  );
});
