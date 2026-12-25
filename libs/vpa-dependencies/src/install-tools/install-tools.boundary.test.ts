import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual } from "@effect/vitest/utils";
import { sha256Of } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  ConfigProvider,
  Effect,
  FileSystem,
  Option,
  Path,
  Record as Rec,
  Ref,
  Stream,
  String as Str,
  pipe,
} from "effect";
import type { Layer, Scope } from "effect";
import { Tar } from "effect/encoding";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";
import { TestClock } from "effect/testing";

import { entryNameOf, targetOf } from "./bin-entry.ts";
import { installTools } from "./index.ts";

/** @hime5 vpa-dependencies.test.install-tools.fixture-services */
type FixtureServices = Layer.Success<typeof fixtureLayer> | Scope.Scope;

type Settings = Parameters<typeof installTools>[1];

/** @hime5 vpa-dependencies.test.install-tools.world */
interface World {
  readonly root: string;
  readonly cache: string;
  readonly requests: Ref.Ref<readonly string[]>;
}

/** @hime5 vpa-dependencies.test.install-tools.answers */
type Answers = Readonly<Record<string, () => Response>>;

/** @hime5 vpa-dependencies.test.install-tools.attempt */
interface Attempt {
  readonly settings: Settings;
  readonly answers: Answers;
  readonly environment?: Readonly<Record<string, string>>;
}

/** @hime5 vpa-dependencies.test.install-tools.outcome */
interface Outcome {
  readonly linked: number;
  readonly messages: readonly string[];
}

/** @hime5 vpa-dependencies.test.install-tools.not-found */
const NOT_FOUND = 404;

/** @hime5 vpa-dependencies.test.install-tools.executable-mode */
const EXECUTABLE = { mode: 0o755 };

/** @hime5 vpa-dependencies.test.install-tools.text-mode */
const TEXT = { mode: 0o644 };

/** @hime5 vpa-dependencies.test.install-tools.platform */
const PLATFORM = `${process.platform}-${process.arch}`;

/** @hime5 vpa-dependencies.test.install-tools.other-platform */
const OTHER = pipe(
  ["linux-x64", "darwin-arm64"],
  Arr.findFirst((platform) => platform !== PLATFORM),
  Option.getOrElse(() => "linux-x64"),
);

/** @hime5 vpa-dependencies.test.install-tools.words */
const WORDS = pipe(PLATFORM, Str.replace("win32", "windows"), Str.replace("x64", "amd64"));

/** @hime5 vpa-dependencies.test.install-tools.lock-file */
const LOCK_FILE = "vpa-lock.json";

/** @hime5 vpa-dependencies.test.install-tools.conflict */
const CONFLICT = "<<<<<<< ours\n{}\n=======\n{ }\n>>>>>>> theirs\n";

/** @hime5 vpa-dependencies.test.install-tools.all-well */
const ALL_WELL: Outcome = { linked: 1, messages: [] };

/** @hime5 vpa-dependencies.test.install-tools.linked-demo */
const LINKED_DEMO = { demo: "demo of version 1.2.3" };

/** @hime5 vpa-dependencies.test.install-tools.nothing-done */
const NOTHING_DONE: Outcome = { linked: 0, messages: [] };

const urlOf = (name: string, version: string): string =>
  `https://github.com/owner/${name}/releases/download/v${version}/${name}-${version}.tar.gz`;

/** @hime5 vpa-dependencies.test.install-tools.url-of-demo */
const URL_OF_DEMO = urlOf("demo", "1.2.3");

const toolAt = (name: string, version: string): Settings => ({
  [`owner/${name}`]: {
    version,
    assets: { [PLATFORM]: `${name}-{version}.tar.gz`, [OTHER]: "other.zip" },
  },
});

/** @hime5 vpa-dependencies.test.install-tools.demo */
const DEMO = toolAt("demo", "1.2.3");

const fileNameOf = (name: string): string => {
  if (process.platform === "win32") {
    return `${name}.exe`;
  }
  return name;
};

const zipped = (tar: Uint8Array<ArrayBuffer>): Promise<Uint8Array> => {
  const stream = new Blob([tar]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).bytes();
};

const answering = (entries: readonly Tar.Entry[]): Effect.Effect<() => Response> =>
  Stream.fromIterable(entries).pipe(
    Stream.pipeThroughChannel(Tar.encode()),
    Stream.mkUint8Array,
    Effect.orDie,
    Effect.flatMap((tar) => Effect.promise(() => zipped(tar))),
    Effect.map((archive) => (): Response => new Response(new Uint8Array(archive))),
  );

const toolArchive = (name: string, version: string): Effect.Effect<() => Response> => {
  const directory = `${name}-${version}`;
  const program = `${directory}/bin/${fileNameOf(name)}`;
  return answering([
    Tar.file(`${directory}/README.md`, "x\n", TEXT),
    Tar.file(program, `${name} of version ${version}`, EXECUTABLE),
  ]);
};

/** @hime5 vpa-dependencies.test.install-tools.releases */
const releases: Effect.Effect<Answers> = Effect.gen(function* answers() {
  return {
    [URL_OF_DEMO]: yield* toolArchive("demo", "1.2.3"),
    [urlOf("demo", "1.3.0")]: yield* toolArchive("demo", "1.3.0"),
    [urlOf("other", "1.0.0")]: yield* toolArchive("other", "1.0.0"),
  };
});

/** @hime5 vpa-dependencies.test.install-tools.published-anew */
const publishedAnew: Effect.Effect<Answers> = answering([
  Tar.file(fileNameOf("demo"), "published anew", EXECUTABLE),
]).pipe(Effect.map((archive) => ({ [URL_OF_DEMO]: archive })));

const urlInRelease = (file: string): string =>
  `https://github.com/owner/demo/releases/download/v1.2.3/${file}`;

/** @hime5 vpa-dependencies.test.install-tools.listing-of-demo */
const LISTING_OF_DEMO = "https://api.github.com/repos/owner/demo/releases/tags/v1.2.3";

/** @hime5 vpa-dependencies.test.install-tools.release-of-two */
const releaseOfTwo: Effect.Effect<Answers> = Effect.gen(function* answers() {
  const demo = `demo-1.2.3-${WORDS}.tar.gz`;
  const helper = `helper-1.2.3-${WORDS}.tar.gz`;
  return {
    [LISTING_OF_DEMO]: (): Response =>
      Response.json({ assets: [{ name: demo }, { name: helper }] }),
    [urlInRelease(demo)]: yield* toolArchive("demo", "1.2.3"),
    [urlInRelease(helper)]: yield* toolArchive("helper", "1.2.3"),
  };
});

/** @hime5 vpa-dependencies.test.install-tools.temporary-directory */
const temporaryDirectory: Effect.Effect<string, never, FixtureServices> =
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.makeTempDirectoryScoped({ prefix: "vpa-dependencies-" })),
    Effect.orDie,
  );

/** @hime5 vpa-dependencies.test.install-tools.new-world */
const newWorld: Effect.Effect<World, never, FixtureServices> = Effect.gen(function* world() {
  const root = yield* temporaryDirectory;
  const cache = yield* temporaryDirectory;
  const requests = yield* Ref.make<readonly string[]>([]);
  return { root, cache, requests };
});

const notFound = (): Response => new Response("", { status: NOT_FOUND });

const sha256At = (answers: Answers, url: string): Effect.Effect<string> => {
  const answer = Option.getOrElse(Rec.get(answers, url), () => notFound);
  return Effect.promise(() => answer().bytes()).pipe(Effect.flatMap(sha256Of));
};

const respondWith =
  ({ requests }: World, answers: Answers) =>
  (
    request: HttpClientRequest.HttpClientRequest,
  ): Effect.Effect<HttpClientResponse.HttpClientResponse> => {
    const answer = Option.getOrElse(Rec.get(answers, request.url), () => notFound);
    return Ref.update(requests, Arr.append(request.url)).pipe(
      Effect.map(() => HttpClientResponse.fromWeb(request, answer())),
    );
  };

const install = (
  world: World,
  { settings, answers, environment = {} }: Attempt,
): Effect.Effect<Outcome, never, FixtureServices> => {
  const client = HttpClient.make(respondWith(world, answers));
  const variables = { XDG_CACHE_HOME: world.cache, LOCALAPPDATA: world.cache, ...environment };
  return installTools(world.root, settings).pipe(
    Effect.provideService(HttpClient.HttpClient, client),
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnvRecord(variables)),
    Effect.map(Option.getOrElse(() => ({ count: NOTHING_DONE.linked, failures: [] }))),
    Effect.match({
      onFailure: ({ message }) => ({ linked: NOTHING_DONE.linked, messages: [message] }),
      onSuccess: ({ count, failures }) => ({
        linked: count,
        messages: pipe(
          failures,
          Arr.map(({ message }) => message),
        ),
      }),
    }),
  );
};

const linkedFile = (
  entry: string,
): Effect.Effect<readonly [string, string], never, FixtureServices> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const target = yield* targetOf(entry);
    const text = yield* Effect.fromOption(target).pipe(
      Effect.flatMap((file) => fs.readFileString(file)),
      Effect.orElseSucceed(() => "nothing"),
    );
    return [path.basename(entry, ".cmd"), text];
  });

const linkedIn = ({
  root,
}: World): Effect.Effect<Readonly<Record<string, string>>, never, FixtureServices> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const bin = path.join(root, "node_modules", ".bin");
    const entries = yield* fs.readDirectory(bin).pipe(Effect.orElseSucceed(() => []));
    const files = yield* Effect.forEach(entries, (entry) => linkedFile(path.join(bin, entry)), {
      concurrency: 1,
    });
    return Rec.fromEntries(files);
  });

const lockIn = ({ root }: World): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    return yield* fs.readFileString(path.join(root, LOCK_FILE)).pipe(Effect.orDie);
  });

const writeLock = ({ root }: World, text: string): Effect.Effect<void, never, FixtureServices> =>
  Effect.gen(function* write() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    yield* fs.writeFileString(path.join(root, LOCK_FILE), text).pipe(Effect.orDie);
  });

const changeTimes = ({ root }: World): Effect.Effect<readonly unknown[], never, FixtureServices> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directories = [root, path.join(root, "node_modules", ".bin")];
    const found = yield* Effect.forEach(directories, (directory) => fs.stat(directory), {
      concurrency: 1,
    }).pipe(Effect.orDie);
    return pipe(
      found,
      Arr.map(({ mtime }) => mtime),
    );
  });

const mentions = ({ messages }: Outcome, phrase: string): boolean =>
  pipe(messages, Arr.some(Str.includes(phrase)));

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

/** @hime5 vpa-dependencies.test.install-tools.sha256-length */
const SHA256_LENGTH = 64;

/** @hime5 vpa-dependencies.test.install-tools.another-sha256 */
const ANOTHER_SHA256 = Str.repeat(SHA256_LENGTH)("0");

/** @hime5 vpa-dependencies.test.install-tools.replaced */
const REPLACED = { [urlOf("demo", "1.0.0")]: ANOTHER_SHA256, [URL_OF_DEMO]: ANOTHER_SHA256 };

/** @hime5 vpa-dependencies.test.install-tools.both-well */
const BOTH_WELL: Outcome = { linked: 2, messages: [] };

/** @hime5 vpa-dependencies.test.install-tools.zero */
const ZERO = 0;

/** @hime5 vpa-dependencies.test.install-tools.last-digit */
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

/** @hime5 vpa-dependencies.test.install-tools.takes-the-value-of-the-settings */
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

/** @hime5 vpa-dependencies.test.install-tools.names-the-place-of-the-value */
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

/** @hime5 vpa-dependencies.test.install-tools.compares-the-whole-value */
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

/** @hime5 vpa-dependencies.test.install-tools.needs-no-request */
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

/** @hime5 vpa-dependencies.test.install-tools.asks-for-the-asset */
const asksForTheAsset = Effect.gen(function* asksForTheAsset() {
  const world = yield* newWorld;
  yield* writeLock(world, lockOf({ [URL_OF_DEMO]: ANOTHER_SHA256 }));
  const settings = listedHelperWith(ANOTHER_SHA256);
  const outcome = yield* install(world, { settings, answers: {} });
  const requested = yield* Ref.get(world.requests);
  assertTrue(mentions(outcome, 'write "assets" beside "sha256" in vite.config.ts'));
  deepStrictEqual(requested, [LISTING_OF_DEMO]);
});

/** @hime5 vpa-dependencies.test.install-tools.passes-over-an-unreadable-lock */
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

/** @hime5 vpa-dependencies.test.install-tools.touches-nothing-twice */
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

/** @hime5 vpa-dependencies.test.install-tools.drops-replaced-entries */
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

/** @hime5 vpa-dependencies.test.install-tools.drops-them-together */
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
