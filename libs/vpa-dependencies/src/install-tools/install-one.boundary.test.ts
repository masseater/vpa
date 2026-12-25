import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, FileSystem, Record as Rec, Ref, String as Str, pipe } from "effect";
import { TestClock } from "effect/testing";

import type { Settings } from "#/settings.ts";

import {
  ALL_WELL,
  changeTimes,
  CONFLICT,
  install,
  LINKED_DEMO,
  linkedIn,
  LISTING_OF_DEMO,
  lockIn,
  mentions,
  newWorld,
  NOTHING_DONE,
  OTHER,
  PLATFORM,
  publishedAnew,
  releaseOfTwo,
  releases,
  sha256At,
  toolAt,
  URL_OF_DEMO,
  urlInRelease,
  urlOf,
  WORDS,
  writeLock,
} from "./install-tools.test.fixture.ts";
import type { Answers, FixtureServices, Outcome, World } from "./install-tools.test.fixture.ts";

/** @hime5 vpa-dependencies.test.install-one.sha256-length */
const SHA256_LENGTH = 64;

/** @hime5 vpa-dependencies.test.install-one.another-sha256 */
const ANOTHER_SHA256 = Str.repeat(SHA256_LENGTH)("0");

/** @hime5 vpa-dependencies.test.install-one.replaced */
const REPLACED = { [urlOf("demo", "1.0.0")]: ANOTHER_SHA256, [URL_OF_DEMO]: ANOTHER_SHA256 };

/** @hime5 vpa-dependencies.test.install-one.both-well */
const BOTH_WELL: Outcome = { linked: 2, messages: [] };

/** @hime5 vpa-dependencies.test.install-one.zero */
const ZERO = 0;

/** @hime5 vpa-dependencies.test.install-one.last-digit */
const LAST_DIGIT = 1;

const demoWith = (sha256: string): Settings => ({
  "owner/demo": {
    version: "1.2.3",
    assets: { [PLATFORM]: "demo-{version}.tar.gz", [OTHER]: "other.zip" },
    sha256: { [PLATFORM]: sha256, [OTHER]: ANOTHER_SHA256 },
  },
});

const listedHelperWith = (sha256: string): Settings => ({
  "owner/demo": { version: "1.2.3", bin: ["helper"], sha256: { [PLATFORM]: sha256 } },
});

const lockOf = (pins: Readonly<Record<string, string>>): string => {
  const lines = pipe(
    Rec.toEntries(pins),
    Arr.map(([url, sha256]) => `  "${url}": "${sha256}"`),
  );
  return `{\n${Arr.join(lines, ",\n")}\n}\n`;
};

const filesIn = ({ root }: World): Effect.Effect<readonly string[], never, FixtureServices> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readDirectory(root)),
    Effect.orDie,
  );

const withOtherEnd = (sha256: string): string => {
  const start = Str.slice(ZERO, -LAST_DIGIT)(sha256);
  if (Str.endsWith("0")(sha256)) {
    return `${start}1`;
  }
  return `${start}0`;
};

const settingsFor = (answers: Answers): Effect.Effect<Settings> =>
  sha256At(answers, URL_OF_DEMO).pipe(Effect.map(demoWith));

const besideOther = (answers: Answers): Effect.Effect<Settings> =>
  settingsFor(answers).pipe(Effect.map((demo) => ({ ...toolAt("other", "1.0.0"), ...demo })));

/** @hime5 vpa-dependencies.test.install-one.takes-the-value-of-the-settings */
const takesTheValueOfTheSettings = Effect.gen(function* takesTheValueOfTheSettings() {
  const world = yield* newWorld;
  const answers = yield* releases;
  const settings = yield* settingsFor(answers);
  const outcome = yield* install(world, { settings, answers });
  const linked = yield* linkedIn(world);
  const files = yield* filesIn(world);
  deepStrictEqual(outcome, ALL_WELL);
  deepStrictEqual({ linked, files }, { linked: LINKED_DEMO, files: ["node_modules"] });
});

/** @hime5 vpa-dependencies.test.install-one.names-the-place-of-the-value */
const namesThePlaceOfTheValue = Effect.gen(function* namesThePlaceOfTheValue() {
  const world = yield* newWorld;
  const answers = yield* publishedAnew;
  const found = yield* sha256At(answers, URL_OF_DEMO);
  const outcome = yield* install(world, { settings: demoWith(ANOTHER_SHA256), answers });
  const files = yield* filesIn(world);
  const place = `"sha256" of owner/demo for ${PLATFORM} in vite.config "dependencies"`;
  const message = `${URL_OF_DEMO} has sha256 ${found}, but ${place} pins ${ANOTHER_SHA256}`;
  deepStrictEqual(outcome, { linked: NOTHING_DONE.linked, messages: [message] });
  deepStrictEqual(files, []);
});

/** @hime5 vpa-dependencies.test.install-one.compares-the-whole-value */
const comparesTheWholeValue = Effect.gen(function* comparesTheWholeValue() {
  const world = yield* newWorld;
  const answers = yield* releases;
  const sha256 = yield* sha256At(answers, URL_OF_DEMO);
  const almost = withOtherEnd(sha256);
  yield* install(world, { settings: demoWith(sha256), answers });
  const outcome = yield* install(world, { settings: demoWith(almost), answers });
  const linked = yield* linkedIn(world);
  assertTrue(mentions(outcome, `pins ${almost}`));
  deepStrictEqual(outcome.linked, NOTHING_DONE.linked);
  deepStrictEqual(linked, LINKED_DEMO);
});

/** @hime5 vpa-dependencies.test.install-one.needs-no-request */
const needsNoRequestOnceUnpacked = Effect.gen(function* needsNoRequestOnceUnpacked() {
  const world = yield* newWorld;
  const elsewhere = yield* newWorld;
  const answers = yield* releaseOfTwo;
  const url = urlInRelease(`helper-1.2.3-${WORDS}.tar.gz`);
  const settings = yield* sha256At(answers, url).pipe(Effect.map(listedHelperWith));
  const first = yield* install(world, { settings, answers });
  const second = yield* install({ ...world, root: elsewhere.root }, { settings, answers: {} });
  const requested = yield* Ref.get(world.requests);
  deepStrictEqual([first, second], [ALL_WELL, ALL_WELL]);
  deepStrictEqual(requested, [LISTING_OF_DEMO, url]);
});

/** @hime5 vpa-dependencies.test.install-one.asks-for-the-asset */
const asksForTheAsset = Effect.gen(function* asksForTheAsset() {
  const world = yield* newWorld;
  yield* writeLock(world, lockOf({ [URL_OF_DEMO]: ANOTHER_SHA256 }));
  const settings = listedHelperWith(ANOTHER_SHA256);
  const outcome = yield* install(world, { settings, answers: {} });
  const requested = yield* Ref.get(world.requests);
  assertTrue(mentions(outcome, 'write "assets" beside "sha256" in vite.config.ts'));
  deepStrictEqual(requested, [LISTING_OF_DEMO]);
});

/** @hime5 vpa-dependencies.test.install-one.passes-over-an-unreadable-lock */
const passesOverAnUnreadableLock = Effect.gen(function* passesOverAnUnreadableLock() {
  const world = yield* newWorld;
  const answers = yield* releases;
  const settings = yield* besideOther(answers);
  yield* writeLock(world, CONFLICT);
  const outcome = yield* install(world, { settings, answers });
  const linked = yield* linkedIn(world);
  const requested = yield* Ref.get(world.requests);
  const kept = yield* lockIn(world);
  assertTrue(mentions(outcome, "vpa-lock.json cannot be read"));
  deepStrictEqual(
    { linked, requested, kept },
    { linked: LINKED_DEMO, requested: [URL_OF_DEMO], kept: CONFLICT },
  );
});

/** @hime5 vpa-dependencies.test.install-one.touches-nothing-twice */
const touchesNothingTwice = Effect.gen(function* touchesNothingTwice() {
  const world = yield* newWorld;
  const answers = yield* releases;
  const settings = yield* settingsFor(answers);
  yield* install(world, { settings, answers });
  const before = yield* changeTimes(world);
  const outcome = yield* install(world, { settings, answers });
  const after = yield* changeTimes(world);
  const requested = yield* Ref.get(world.requests);
  deepStrictEqual(after, before);
  deepStrictEqual({ outcome, requested }, { outcome: ALL_WELL, requested: [URL_OF_DEMO] });
});

/** @hime5 vpa-dependencies.test.install-one.drops-replaced-entries */
const dropsReplacedEntries = Effect.gen(function* dropsReplacedEntries() {
  const world = yield* newWorld;
  const answers = yield* releases;
  const settings = yield* besideOther(answers);
  const urlOfOther = urlOf("other", "1.0.0");
  const sha256 = yield* sha256At(answers, urlOfOther);
  const kept = { [urlOf("other", "0.9.0")]: ANOTHER_SHA256, [urlOfOther]: sha256 };
  yield* writeLock(world, lockOf({ ...REPLACED, ...kept }));
  const outcome = yield* install(world, { settings, answers });
  const lock = yield* lockIn(world);
  deepStrictEqual({ outcome, lock }, { outcome: BOTH_WELL, lock: lockOf(kept) });
});

/** @hime5 vpa-dependencies.test.install-one.drops-them-together */
const dropsThemTogether = Effect.gen(function* dropsThemTogether() {
  const world = yield* newWorld;
  const answers = yield* releases;
  const settings = yield* settingsFor(answers);
  yield* writeLock(world, lockOf(REPLACED));
  const outcomes = yield* Effect.forEach(
    [world, world],
    (each) => install(each, { settings, answers }),
    { concurrency: "unbounded" },
  ).pipe(TestClock.withLive);
  const files = yield* filesIn(world);
  const requested = yield* Ref.get(world.requests);
  deepStrictEqual(outcomes, [ALL_WELL, ALL_WELL]);
  deepStrictEqual({ files, requested }, { files: ["node_modules"], requested: [URL_OF_DEMO] });
});

layer(fixtureLayer)("a tool whose settings hold its sha256", (it) => {
  it.effect("is installed by that value and leaves no lock", () => takesTheValueOfTheSettings);

  it.effect(
    "is refused with the place of the value when the download differs",
    () => namesThePlaceOfTheValue,
  );

  it.effect(
    "is not taken from the cache when only the end of the value differs",
    () => comparesTheWholeValue,
  );

  it.effect(
    "is the file that names its bin without assets, and needs no request once unpacked",
    () => needsNoRequestOnceUnpacked,
  );

  it.effect(
    "asks GitHub for the file name instead of the lock, and says how to avoid it",
    () => asksForTheAsset,
  );

  it.effect("is installed beside a lock that cannot be read", () => passesOverAnUnreadableLock);

  it.effect("is neither downloaded nor linked again in a second run", () => touchesNothingTwice);
});

layer(fixtureLayer)("the lock entries that sha256 in the settings replaces", (it) => {
  it.effect("go, and those of the other tools stay", () => dropsReplacedEntries);

  it.effect("go with the file when two installs run at the same time", () => dropsThemTogether);
});
