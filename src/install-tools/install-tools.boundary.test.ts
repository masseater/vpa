import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { assertTrue, deepStrictEqual, strictEqual } from "@effect/vitest/utils";
import {
  Array as Arr,
  Boolean as Bool,
  ConfigProvider,
  Effect,
  Exit,
  FileSystem,
  Option,
  Path,
  Record as Rec,
  Ref,
  Stream,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError, Scope } from "effect";
import { Tar } from "effect/encoding";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { TestClock } from "effect/testing";

import { installTools } from "./install-tools.ts";

/** @hime5 vite-plus-adopt.test.install-tools.fixture-services */
type FixtureServices =
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

const lines = (...rows: readonly string[]): string => `${Arr.join(rows, "\n")}\n`;

const directoryWith = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* directory() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const root = yield* fs
      .makeTempDirectoryScoped({ prefix: "vite-plus-adopt-" })
      .pipe(Effect.orDie);
    yield* Effect.forEach(
      Rec.toEntries(files),
      ([file, source]) => {
        const target = path.join(root, file);
        return fs
          .makeDirectory(path.dirname(target), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(target, source)));
      },
      { concurrency: 1 },
    ).pipe(Effect.orDie);
    yield* spawner
      .exitCode(ChildProcess.make("git", ["init", "-q"], { cwd: root }))
      .pipe(Effect.orDie);
    return root;
  });

const tarGzArchive = (files: Readonly<Record<string, string>>): Effect.Effect<Uint8Array> =>
  Stream.fromIterable(
    pipe(
      Rec.toEntries(files),
      Arr.map(([name, source]) => Tar.file(name, source, { mode: 0o755 })),
    ),
  ).pipe(
    Stream.pipeThroughChannel(Tar.encode()),
    Stream.mkUint8Array,
    Effect.flatMap((tar) =>
      Effect.promise(() =>
        new Response(new Blob([tar]).stream().pipeThrough(new CompressionStream("gzip"))).bytes(),
      ),
    ),
    Effect.orDie,
  );

type InstallExit = Effect.Success<ReturnType<typeof install>>;

/** @hime5 vite-plus-adopt.test.install-tools.none */
const NONE = 0;

/** @hime5 vite-plus-adopt.test.install-tools.one */
const ONE = 1;

/** @hime5 vite-plus-adopt.test.install-tools.hex */
const HEX = 16;

/** @hime5 vite-plus-adopt.test.install-tools.byte-digits */
const BYTE_DIGITS = 2;

/** @hime5 vite-plus-adopt.test.install-tools.server-error */
const SERVER_ERROR = 500;

/** @hime5 vite-plus-adopt.test.install-tools.expired-signed-url */
const EXPIRED_SIGNED_URL = 618;

/** @hime5 vite-plus-adopt.test.install-tools.platform */
const PLATFORM = `${process.platform}-${process.arch}`;

/** @hime5 vite-plus-adopt.test.install-tools.other-platform */
const OTHER = pipe(
  ["linux-x64", "darwin-arm64"],
  Arr.findFirst((platform) => platform !== PLATFORM),
  Option.getOrElse(() => "linux-x64"),
);

/** @hime5 vite-plus-adopt.test.install-tools.url-of-demo */
const URL_OF_DEMO = "https://github.com/owner/demo/releases/download/v1.2.3/demo-1.2.3.tar.gz";

/** @hime5 vite-plus-adopt.test.install-tools.archive */
const ARCHIVE = { "demo-1.2.3/bin/demo": "#!/bin/sh\necho demo\n", "demo-1.2.3/README.md": "x\n" };

/** @hime5 vite-plus-adopt.test.install-tools.config */
const config = lines(
  "export default {",
  "  tools: {",
  `    "owner/demo": { version: "1.2.3", assets: { "${PLATFORM}": "demo-{version}.tar.gz", "${OTHER}": "other.zip" } },`,
  "  },",
  "};",
);

const hexByte = (byte: number): string => Str.padStart(BYTE_DIGITS, "0")(byte.toString(HEX));

const hexOf = (digest: ArrayBuffer): string => {
  const bytes = [...new Uint8Array(digest)];
  return pipe(bytes, Arr.map(hexByte), Arr.join(""));
};

const sha256 = (bytes: Uint8Array): Effect.Effect<string> =>
  Effect.promise(() => crypto.subtle.digest("SHA-256", new Uint8Array(bytes))).pipe(
    Effect.map(hexOf),
  );

/** @hime5 vite-plus-adopt.test.install-tools.run */
interface Run {
  readonly root: string;
  readonly cache: string;
  readonly requests: Ref.Ref<readonly string[]>;
  readonly expiring: number;
}

const prepare = (
  configText: string,
  files: Readonly<Record<string, string>> = {},
): Effect.Effect<Run, never, FixtureServices> =>
  Effect.gen(function* prepareRun() {
    const fs = yield* FileSystem.FileSystem;
    const root = yield* directoryWith({ ...files, "vite.config.ts": configText });
    const cache = yield* fs
      .makeTempDirectoryScoped({ prefix: "vpa-tool-cache-" })
      .pipe(Effect.orDie);
    const requests = yield* Ref.make<readonly string[]>([]);
    return { root, cache, requests, expiring: NONE };
  });

const expiredSignedUrl = (): Response => {
  const response = new Response("jwt:expired", { status: SERVER_ERROR });
  Object.defineProperty(response, "status", { value: EXPIRED_SIGNED_URL });
  return response;
};

const respondWith =
  ({ requests, expiring }: Run, archive: Uint8Array) =>
  (
    request: HttpClientRequest.HttpClientRequest,
  ): Effect.Effect<HttpClientResponse.HttpClientResponse> =>
    Ref.getAndUpdate(requests, (urls) => [...urls, request.url]).pipe(
      Effect.map((earlier) =>
        Bool.match(earlier.length < expiring, {
          onTrue: expiredSignedUrl,
          onFalse: () => new Response(archive),
        }),
      ),
      Effect.map((body) => HttpClientResponse.fromWeb(request, body)),
    );

const install = (
  run: Run,
  archive: Uint8Array,
  environment: Readonly<Record<string, string>> = {},
): Effect.Effect<
  Exit.Exit<Option.Option<number>, Effect.Error<ReturnType<typeof installTools>>>,
  never,
  FixtureServices
> => {
  const client = HttpClient.make(respondWith(run, archive));
  const variables = { XDG_CACHE_HOME: run.cache, LOCALAPPDATA: run.cache, ...environment };
  return installTools(run.root).pipe(
    Effect.provideService(HttpClient.HttpClient, client),
    Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnvRecord(variables)),
    Effect.exit,
  );
};

const lockOf = (
  root: string,
): Effect.Effect<string, PlatformError.PlatformError, FixtureServices> =>
  Effect.gen(function* readLock() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    return yield* fs.readFileString(path.join(root, "vpa-lock.json"));
  });

const messageOf = (exit: InstallExit): Option.Option<string> =>
  pipe(
    Exit.findErrorOption(exit),
    Option.map(({ message }) => message),
  );

/** @hime5 vite-plus-adopt.test.install-tools.links-the-binary */
const linksTheBinary = Effect.gen(function* linksTheBinary() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const archive = yield* tarGzArchive(ARCHIVE);
  const run = yield* prepare(config);
  const exit = yield* install(run, archive);
  deepStrictEqual(exit, Exit.succeed(Option.some(ONE)));
  if (process.platform !== "win32") {
    const target = yield* fs.readLink(path.join(run.root, "node_modules", ".bin", "demo"));
    assertTrue(Str.startsWith(run.cache)(target));
    assertTrue(Str.endsWith(path.join("bin", "demo"))(target));
  }
});

/** @hime5 vite-plus-adopt.test.install-tools.records-the-checksum */
const recordsTheChecksum = Effect.gen(function* recordsTheChecksum() {
  const archive = yield* tarGzArchive(ARCHIVE);
  const run = yield* prepare(config);
  yield* install(run, archive);
  const expected = yield* sha256(archive);
  const lock = yield* lockOf(run.root);
  assertTrue(Str.includes(`"${URL_OF_DEMO}": "${expected}"`)(lock));
  const requested = yield* Ref.get(run.requests);
  deepStrictEqual(requested, [URL_OF_DEMO]);
});

/** @hime5 vite-plus-adopt.test.install-tools.reuses-the-cache */
const reusesTheCacheOnceLocked = Effect.gen(function* reusesTheCacheOnceLocked() {
  const archive = yield* tarGzArchive(ARCHIVE);
  const run = yield* prepare(config);
  yield* install(run, archive);
  yield* install(run, archive);
  const requested = yield* Ref.get(run.requests);
  strictEqual(requested.length, ONE);
});

/** @hime5 vite-plus-adopt.test.install-tools.asks-again-when-expired */
const asksAgainWhenTheSignedUrlExpired = Effect.gen(function* asksAgainWhenTheSignedUrlExpired() {
  const archive = yield* tarGzArchive(ARCHIVE);
  const run = yield* prepare(config);
  const exit = yield* install({ ...run, expiring: ONE }, archive).pipe(TestClock.withLive);
  deepStrictEqual(exit, Exit.succeed(Option.some(ONE)));
  const requested = yield* Ref.get(run.requests);
  deepStrictEqual(requested, [URL_OF_DEMO, URL_OF_DEMO]);
});

/** @hime5 vite-plus-adopt.test.install-tools.fails-when-the-asset-changed */
const failsWhenTheAssetChanged = Effect.gen(function* failsWhenTheAssetChanged() {
  const archive = yield* tarGzArchive(ARCHIVE);
  const replaced = yield* tarGzArchive({ "demo-1.2.3/bin/demo": "tampered\n" });
  const first = yield* prepare(config);
  yield* install(first, archive);
  const lock = yield* lockOf(first.root);
  const second = yield* prepare(config, { "vpa-lock.json": lock });
  const exit = yield* install(second, replaced);
  const mentionsPin = messageOf(exit).pipe(Option.exists(Str.includes("vpa-lock.json pins")));
  assertTrue(mentionsPin);
});

/** @hime5 vite-plus-adopt.test.install-tools.skips-when-disabled */
const skipsWhenDisabled = Effect.gen(function* skipsWhenDisabled() {
  const archive = yield* tarGzArchive(ARCHIVE);
  const run = yield* prepare(config);
  const exit = yield* install(run, archive, { VPA_TOOLS: "false" });
  deepStrictEqual(exit, Exit.succeed(Option.none()));
  const requested = yield* Ref.get(run.requests);
  deepStrictEqual(requested, []);
});

/** @hime5 vite-plus-adopt.test.install-tools.skips-other-platforms */
const skipsAToolWithoutThisPlatform = Effect.gen(function* skipsAToolWithoutThisPlatform() {
  const archive = yield* tarGzArchive(ARCHIVE);
  const run = yield* prepare(
    lines(
      "export default {",
      `  tools: { "owner/demo": { version: "1.2.3", assets: { "${OTHER}": "demo.zip" } } },`,
      "};",
    ),
  );
  const exit = yield* install(run, archive);
  deepStrictEqual(exit, Exit.succeed(Option.some(NONE)));
  const requested = yield* Ref.get(run.requests);
  deepStrictEqual(requested, []);
});

/** @hime5 vite-plus-adopt.test.install-tools.needs-a-base */
const needsABaseWithoutAnOwner = Effect.gen(function* needsABaseWithoutAnOwner() {
  const archive = yield* tarGzArchive(ARCHIVE);
  const run = yield* prepare(
    lines(
      "export default {",
      `  tools: { dotnet: { version: "1.0.0", assets: { "${PLATFORM}": "dotnet.tar.gz" } } },`,
      "};",
    ),
  );
  const exit = yield* install(run, archive);
  const asksForBase = messageOf(exit).pipe(Option.exists(Str.includes('needs a "base" URL')));
  assertTrue(asksForBase);
});

layer(fixtureLayer)("installTools", (it) => {
  it.effect("links the binary into node_modules/.bin", () => linksTheBinary);

  it.effect("records the checksum of what it downloaded", () => recordsTheChecksum);

  it.effect(
    "fetches once and reuses the cache once the checksum is locked",
    () => reusesTheCacheOnceLocked,
  );

  it.effect(
    "asks github.com again when the signed release asset URL has expired",
    () => asksAgainWhenTheSignedUrlExpired,
  );

  it.effect(
    "fails when an asset no longer matches the locked checksum",
    () => failsWhenTheAssetChanged,
  );

  it.effect("does nothing when VPA_TOOLS is false", () => skipsWhenDisabled);

  it.effect(
    "skips a tool that has no asset for this platform",
    () => skipsAToolWithoutThisPlatform,
  );

  it.effect("asks for a base URL when the name has no owner", () => needsABaseWithoutAnOwner);
});
