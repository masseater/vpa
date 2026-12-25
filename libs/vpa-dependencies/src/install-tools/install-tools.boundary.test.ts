import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, FileSystem, Path, Ref, String as Str, pipe } from "effect";
import { Tar } from "effect/encoding";
import { TestClock } from "effect/testing";

import type { Settings } from "#/settings.ts";

import { entryNameOf, targetOf } from "./bin-entry.ts";
import {
  ALL_WELL,
  answering,
  changeTimes,
  CONFLICT,
  DEMO,
  EXECUTABLE,
  fileNameOf,
  install,
  linkedIn,
  lockIn,
  mentions,
  newWorld,
  notFound,
  NOTHING_DONE,
  OTHER,
  PLATFORM,
  publishedAnew,
  releaseOfTwo,
  releases,
  sha256At,
  TEXT,
  toolArchive,
  toolAt,
  URL_OF_DEMO,
  writeLock,
} from "./install-tools.test.fixture.ts";
import type { FixtureServices, World, Answers, Attempt } from "./install-tools.test.fixture.ts";

/** @hime5 vpa-dependencies.test.install-tools.server-error */
const SERVER_ERROR = 500;

/** @hime5 vpa-dependencies.test.install-tools.expired-signed-url */
const EXPIRED_SIGNED_URL = 618;

const installedWorld = (answers: Answers): Effect.Effect<World, never, FixtureServices> =>
  newWorld.pipe(Effect.tap((world) => install(world, { settings: DEMO, answers })));

/** @hime5 vpa-dependencies.test.install-tools.pinned-world */
const pinnedWorld: Effect.Effect<World, never, FixtureServices> = Effect.gen(function* world() {
  const answers = yield* releases;
  const first = yield* installedWorld(answers);
  const lock = yield* lockIn(first);
  const second = yield* newWorld;
  yield* writeLock(second, lock);
  return second;
});

const fileNamesIn = ({
  root,
  cache,
}: World): Effect.Effect<readonly string[], never, FixtureServices> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const files = yield* Effect.forEach(
      [root, cache],
      (directory) => fs.readDirectory(directory, { recursive: true }),
      { concurrency: 1 },
    ).pipe(Effect.orDie);
    return pipe(
      Arr.flatten(files),
      Arr.map((file) => path.basename(file)),
    );
  });

/** @hime5 vpa-dependencies.test.install-tools.links-the-executable */
const linksTheExecutable = Effect.gen(function* linksTheExecutable() {
  const world = yield* newWorld;
  const archive = yield* answering([
    Tar.file("demo/README.md", "a directory of the same name", TEXT),
    Tar.file(`lib/demo/bin/${fileNameOf("demo")}`, "a deeper one", EXECUTABLE),
    Tar.file(`usr/bin/${fileNameOf("demo")}`, "the program", EXECUTABLE),
  ]);
  const answers = { [URL_OF_DEMO]: archive };
  const outcome = yield* install(world, { settings: DEMO, answers });
  const linked = yield* linkedIn(world);
  deepStrictEqual({ outcome, linked }, { outcome: ALL_WELL, linked: { demo: "the program" } });
});

/** @hime5 vpa-dependencies.test.install-tools.passes-over-text-files */
const passesOverTextFiles = Effect.gen(function* passesOverTextFiles() {
  const world = yield* newWorld;
  const archive = yield* answering([
    Tar.file("completions/demo", "a script for a shell", TEXT),
    Tar.file("usr/local/bin/demo", "the program", EXECUTABLE),
  ]);
  yield* install(world, { settings: DEMO, answers: { [URL_OF_DEMO]: archive } });
  const linked = yield* linkedIn(world);
  deepStrictEqual(linked, { demo: "the program" });
});

/** @hime5 vpa-dependencies.test.install-tools.names-a-missing-binary */
const namesAMissingBinary = Effect.gen(function* namesAMissingBinary() {
  const world = yield* newWorld;
  const answers = yield* releases;
  const settings: Settings = {
    "owner/demo": {
      version: "1.2.3",
      bin: ["demo", "absent"],
      assets: { [PLATFORM]: "demo-{version}.tar.gz" },
    },
  };
  const outcome = yield* install(world, { settings, answers });
  const linked = yield* linkedIn(world);
  assertTrue(mentions(outcome, "has no executable file absent in its archive"));
  deepStrictEqual(linked, {});
});

/** @hime5 vpa-dependencies.test.install-tools.is-unpacked-alone */
const isUnpackedAlone = Effect.gen(function* isUnpackedAlone() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const answers = yield* publishedAnew;
  const { root } = yield* installedWorld(answers);
  const link = path.join(root, "node_modules", ".bin", entryNameOf("demo"));
  const program = yield* targetOf(link).pipe(Effect.flatMap(Effect.fromOption));
  const files = yield* fs.readDirectory(path.dirname(program));
  deepStrictEqual(files, [fileNameOf("demo")]);
});

/** @hime5 vpa-dependencies.test.install-tools.keeps-inside */
const keepsNothingThatReachesOutside = Effect.gen(function* keepsNothingThatReachesOutside() {
  const world = yield* newWorld;
  const archive = yield* answering([
    Tar.file(fileNameOf("program"), "the program", EXECUTABLE),
    Tar.file("../../../../../escaped", "written outside", TEXT),
  ]);
  const settings: Settings = {
    "owner/demo": {
      version: "1.2.3",
      bin: ["program"],
      assets: { [PLATFORM]: "demo-{version}.tar.gz" },
    },
  };
  const outcome = yield* install(world, { settings, answers: { [URL_OF_DEMO]: archive } });
  const names = yield* fileNamesIn(world);
  const left = pipe(names, Arr.intersection([fileNameOf("program"), "escaped"]));
  assertTrue(mentions(outcome, ".."));
  deepStrictEqual({ linked: outcome.linked, left }, { linked: NOTHING_DONE.linked, left: [] });
});

const expiredSignedUrl = (): Response => {
  const response = new Response("jwt:expired", { status: SERVER_ERROR });
  Object.defineProperty(response, "status", { value: EXPIRED_SIGNED_URL });
  return response;
};

/** @hime5 vpa-dependencies.test.install-tools.asks-again-when-expired */
const asksAgainWhenTheSignedUrlExpired = Effect.gen(function* asksAgainWhenTheSignedUrlExpired() {
  const world = yield* newWorld;
  const archive = yield* toolArchive("demo", "1.2.3");
  const remaining = [expiredSignedUrl, archive].values();
  const next = (): Response => {
    const { value: answer = notFound } = remaining.next();
    return answer();
  };
  const outcome = yield* install(world, {
    settings: DEMO,
    answers: { [URL_OF_DEMO]: next },
  }).pipe(TestClock.withLive);
  const requested = yield* Ref.get(world.requests);
  deepStrictEqual(
    { outcome, requested },
    { outcome: ALL_WELL, requested: [URL_OF_DEMO, URL_OF_DEMO] },
  );
});

/** @hime5 vpa-dependencies.test.install-tools.refuses-a-changed-asset */
const refusesAChangedAsset = Effect.gen(function* refusesAChangedAsset() {
  const world = yield* pinnedWorld;
  const lock = yield* lockIn(world);
  const answers = yield* publishedAnew;
  const outcome = yield* install(world, { settings: DEMO, answers });
  const linked = yield* linkedIn(world);
  const kept = yield* lockIn(world);
  assertTrue(mentions(outcome, "vpa-lock.json pins"));
  deepStrictEqual({ linked, kept }, { linked: {}, kept: lock });
});

/** @hime5 vpa-dependencies.test.install-tools.follows-a-new-pin */
const followsANewPin = Effect.gen(function* followsANewPin() {
  const first = yield* releases;
  const answers = yield* publishedAnew;
  const world = yield* installedWorld(first);
  const other = yield* installedWorld(answers);
  const lock = yield* lockIn(other);
  yield* writeLock(world, lock);
  yield* install(world, { settings: DEMO, answers });
  const linked = yield* linkedIn(world);
  deepStrictEqual(linked, { demo: "published anew" });
});

/** @hime5 vpa-dependencies.test.install-tools.refuses-an-unreadable-lock */
const refusesAnUnreadableLock = Effect.gen(function* refusesAnUnreadableLock() {
  const world = yield* newWorld;
  const answers = yield* releases;
  yield* writeLock(world, CONFLICT);
  const outcome = yield* install(world, { settings: DEMO, answers });
  const requested = yield* Ref.get(world.requests);
  const kept = yield* lockIn(world);
  assertTrue(mentions(outcome, "vpa-lock.json cannot be read"));
  deepStrictEqual({ requested, kept }, { requested: [], kept: CONFLICT });
});

/** @hime5 vpa-dependencies.test.install-tools.finds-another-asset */
const findsAnotherAsset = Effect.gen(function* findsAnotherAsset() {
  const world = yield* newWorld;
  const answers = yield* releaseOfTwo;
  const first = yield* install(world, {
    settings: { "owner/demo": { version: "1.2.3" } },
    answers,
  });
  const second = yield* install(world, {
    settings: { "owner/demo": { version: "1.2.3", bin: ["helper"] } },
    answers,
  });
  const linked = yield* linkedIn(world);
  deepStrictEqual([first, second], [ALL_WELL, ALL_WELL]);
  deepStrictEqual(linked, { helper: "helper of version 1.2.3" });
});

/** @hime5 vpa-dependencies.test.install-tools.downloads-once */
const downloadsOnce = Effect.gen(function* downloadsOnce() {
  const world = yield* pinnedWorld;
  const { root } = yield* pinnedWorld;
  const answers = yield* releases;
  const outcomes = yield* Effect.forEach(
    [world, { ...world, root }],
    (each) => install(each, { settings: DEMO, answers }),
    { concurrency: "unbounded" },
  ).pipe(TestClock.withLive);
  const requested = yield* Ref.get(world.requests);
  deepStrictEqual(outcomes, [ALL_WELL, ALL_WELL]);
  deepStrictEqual(requested, [URL_OF_DEMO]);
});

/** @hime5 vpa-dependencies.test.install-tools.does-nothing-twice */
const doesNothingTwice = Effect.gen(function* doesNothingTwice() {
  const world = yield* newWorld;
  const answers = yield* releases;
  yield* install(world, { settings: DEMO, answers });
  const before = yield* changeTimes(world);
  const outcome = yield* install(world, { settings: DEMO, answers });
  const after = yield* changeTimes(world);
  const requested = yield* Ref.get(world.requests);
  deepStrictEqual(after, before);
  deepStrictEqual({ outcome, requested }, { outcome: ALL_WELL, requested: [URL_OF_DEMO] });
});

/** @hime5 vpa-dependencies.test.install-tools.keeps-the-others */
const keepsTheOthers = Effect.gen(function* keepsTheOthers() {
  const world = yield* newWorld;
  const answers = yield* releases;
  const settings = { ...toolAt("gone", "1.0.0"), ...DEMO };
  const outcome = yield* install(world, { settings, answers });
  const linked = yield* linkedIn(world);
  const lock = yield* lockIn(world);
  assertTrue(mentions(outcome, "owner/gone@1.0.0"));
  assertTrue(Str.includes(URL_OF_DEMO)(lock));
  deepStrictEqual(linked, { demo: "demo of version 1.2.3" });
});

const worldWithoutLock = (answers: Answers): Effect.Effect<World, never, FixtureServices> =>
  Effect.gen(function* world() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const { cache } = yield* installedWorld(answers);
    const sha256 = yield* sha256At(answers, URL_OF_DEMO);
    const kept = path.join(cache, "vpa", "tools", "owner", "demo", sha256);
    const names = yield* fs.readDirectory(kept);
    const locks = pipe(names, Arr.filter(Str.endsWith(".lock")));
    yield* fs.remove(kept, { recursive: true });
    yield* Effect.forEach(
      locks,
      (lock) => fs.makeDirectory(path.join(kept, lock), { recursive: true }),
      { concurrency: 1 },
    );
    return { ...(yield* newWorld), cache };
  }).pipe(Effect.orDie);

/** @hime5 vpa-dependencies.test.install-tools.names-an-unusable-cache */
const namesAnUnusableCache = Effect.gen(function* namesAnUnusableCache() {
  const answers = yield* releases;
  const world = yield* worldWithoutLock(answers);
  const settings = { ...DEMO, ...toolAt("other", "1.0.0") };
  const outcome = yield* install(world, { settings, answers });
  const linked = yield* linkedIn(world);
  assertTrue(mentions(outcome, `owner/demo@1.2.3 cannot be kept under ${world.cache}`));
  deepStrictEqual(linked, { other: "other of version 1.0.0" });
});

/** @hime5 vpa-dependencies.test.install-tools.follows-the-settings */
const followsTheSettings = Effect.gen(function* followsTheSettings() {
  const world = yield* newWorld;
  const elsewhere: World = { ...(yield* newWorld), root: world.root };
  const answers = yield* releases;
  yield* install(elsewhere, { settings: toolAt("other", "1.0.0"), answers });
  yield* install(world, { settings: DEMO, answers });
  yield* install(world, { settings: toolAt("demo", "1.3.0"), answers });
  const updated = yield* linkedIn(world);
  yield* install(world, { settings: {}, answers });
  const left = yield* linkedIn(world);
  deepStrictEqual(
    [updated, left],
    [
      { demo: "demo of version 1.3.0", other: "other of version 1.0.0" },
      { other: "other of version 1.0.0" },
    ],
  );
});

const asksNothing = (attempt: Attempt): Effect.Effect<void, never, FixtureServices> =>
  Effect.gen(function* asks() {
    const world = yield* newWorld;
    const outcome = yield* install(world, attempt);
    const requested = yield* Ref.get(world.requests);
    deepStrictEqual({ outcome, requested }, { outcome: NOTHING_DONE, requested: [] });
  });

/** @hime5 vpa-dependencies.test.install-tools.needs-a-base */
const needsABaseWithoutAnOwner = Effect.gen(function* needsABaseWithoutAnOwner() {
  const world = yield* newWorld;
  const settings: Settings = {
    dotnet: { version: "1.0.0", assets: { [PLATFORM]: "dotnet.tar.gz" } },
  };
  const outcome = yield* install(world, { settings, answers: {} });
  assertTrue(mentions(outcome, 'needs a "base" URL'));
});

layer(fixtureLayer)("the archive of a tool", (it) => {
  it.effect("gives the executable of the tool's name that lies highest", () => linksTheExecutable);

  it.effect.skipIf(process.platform === "win32")(
    "gives no file of that name that cannot be run",
    () => passesOverTextFiles,
  );

  it.effect("is named with the binary that it does not hold", () => namesAMissingBinary);

  it.effect("leaves only its files in the cache", () => isUnpackedAlone);

  it.effect(
    "leaves nothing behind when it reaches outside its directory",
    () => keepsNothingThatReachesOutside,
  );
});

layer(fixtureLayer)("the download of a tool", (it) => {
  it.effect(
    "is asked for again when the signed URL of the release asset has expired",
    () => asksAgainWhenTheSignedUrlExpired,
  );

  it.effect(
    "is refused when it no longer matches its pin, which stays",
    () => refusesAChangedAsset,
  );

  it.effect(
    "is replaced when the lock pins another file for the same version",
    () => followsANewPin,
  );

  it.effect("is not downloaded while the lock holds a conflict", () => refusesAnUnreadableLock);

  it.effect("is looked up in the release again when it lacks the binary", () => findsAnotherAsset);

  it.effect("is downloaded once for two installs at the same time", () => downloadsOnce);
});

layer(fixtureLayer)("the tools of a repository", (it) => {
  it.effect("are neither downloaded nor linked again in a second run", () => doesNothingTwice);

  it.effect("are linked and pinned when another one fails", () => keepsTheOthers);

  it.effect("are linked when the cache takes no lock for another one", () => namesAnUnusableCache);

  it.effect(
    "follow their version, and leave node_modules/.bin once they left the settings",
    () => followsTheSettings,
  );

  it.effect("are left out when VPA_TOOLS is false", () =>
    asksNothing({ settings: DEMO, answers: {}, environment: { VPA_TOOLS: "false" } }),
  );

  it.effect("are left out on a platform they name no asset for", () =>
    asksNothing({
      settings: { "owner/demo": { version: "1.2.3", assets: { [OTHER]: "demo.zip" } } },
      answers: {},
    }),
  );

  it.effect("need a base URL when their name has no owner", () => needsABaseWithoutAnOwner);
});
