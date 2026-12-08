import { describe, expect, it } from "@effect/vitest";
import {
  Array as Arr,
  ConfigProvider,
  Effect,
  Option,
  Record as Rec,
  Ref,
  String as Str,
  pipe,
} from "effect";
import { HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";

import type { Lock } from "./lock.ts";
import { PLATFORMS } from "./pick-asset.ts";
import type { Planned } from "./plan.ts";
import { resolveAsset } from "./resolve-asset.ts";
import type { Resolved } from "./resolve-asset.ts";

/**
 * HTTP status the fake GitHub API answers with when no release is given, so resolution has to fall
 * back or fail.
 * @hime5 vite-plus-adopt.test.resolve-asset.forbidden-status
 */
const FORBIDDEN = 403;

/**
 * Hex length of a SHA-256 digest, used to pad fake per-platform digests to a realistic size.
 * @hime5 vite-plus-adopt.test.resolve-asset.digest-length
 */
const DIGEST_LENGTH = 64;

/**
 * Archive file endings the fake release uses for each Node platform, mimicking Go-style release
 * naming.
 * @hime5 vite-plus-adopt.test.resolve-asset.platform-suffixes
 */
const SUFFIXES: Readonly<Record<string, string>> = {
  "linux-x64": "linux-amd64.tar.gz",
  "linux-arm64": "linux-arm64.tar.gz",
  "darwin-x64": "darwin-amd64.tar.gz",
  "darwin-arm64": "darwin-arm64.tar.gz",
  "win32-x64": "windows-amd64.zip",
};

/**
 * Builds a distinct fake SHA-256 hex digest for a platform from its position in the known platform
 * list.
 */
const digestOf = (platform: string): string =>
  pipe(
    PLATFORMS,
    Arr.findFirstIndex((known) => known === platform),
    Option.getOrElse(() => DIGEST_LENGTH),
    String,
    (digit) => Str.padEnd(DIGEST_LENGTH, "f")(digit),
  );

/** Download URL of the fake release asset for a version and platform. */
const urlOf = (version: string, platform: string): string =>
  `https://github.com/owner/demo/releases/download/v${version}/demo-${version}-${Rec.get(SUFFIXES, platform).pipe(Option.getOrElse(() => platform))}`;

/**
 * Fake GitHub release listing that carries a checksums file and a digested asset for every
 * platform.
 * @hime5 vite-plus-adopt.test.resolve-asset.release
 */
const RELEASE = {
  assets: [
    {
      name: "checksums.txt",
      browser_download_url: urlOf("1.2.3", "checksums.txt"),
    },
    ...pipe(
      PLATFORMS,
      Arr.map((platform) => ({
        name: `demo-${platform}`,
        browser_download_url: urlOf("1.2.3", platform),
        digest: `sha256:${digestOf(platform)}`,
      })),
    ),
  ],
};

/** Planned tool entry for the demo repository at a version on linux-x64 with no pinned URL. */
const plannedFor = (version: string): Planned => ({
  name: "owner/demo",
  version,
  platform: "linux-x64",
  url: Option.none(),
  bins: ["demo"],
});

/**
 * Answers each fake request with the release JSON, or with a forbidden response when none is given.
 */
const responseOf = (release: Option.Option<unknown>) => (): Response =>
  Option.match(release, {
    onNone: () => new Response("forbidden", { status: FORBIDDEN }),
    onSome: (json) => Response.json(json),
  });

/**
 * Runs asset resolution against a recording fake HTTP client and returns the result with the URLs
 * requested.
 */
const resolve = (
  planned: Planned,
  lock: Lock,
  release: Option.Option<unknown>,
): Effect.Effect<readonly [Resolved | string, readonly string[]]> =>
  Effect.gen(function* run() {
    const requests = yield* Ref.make<readonly string[]>([]);
    const body = responseOf(release);
    const reply = (
      request: HttpClientRequest.HttpClientRequest,
    ): HttpClientResponse.HttpClientResponse => HttpClientResponse.fromWeb(request, body());
    const handle = (
      request: HttpClientRequest.HttpClientRequest,
    ): Effect.Effect<HttpClientResponse.HttpClientResponse> =>
      Ref.update(requests, (urls) => [...urls, request.url]).pipe(Effect.as(reply(request)));
    const client = HttpClient.make(handle);
    const resolved = yield* resolveAsset(lock)(planned).pipe(
      Effect.provideService(HttpClient.HttpClient, client),
      Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnvRecord({})),
      Effect.catch((error) => Effect.succeed(error.message)),
    );
    return [resolved, yield* Ref.get(requests)] as const;
  });

describe("resolveAsset", () => {
  it.effect("lists the release and pins the asset of every platform", () =>
    Effect.gen(function* listsTheRelease() {
      const [resolved, requests] = yield* resolve(plannedFor("1.2.3"), {}, Option.some(RELEASE));

      expect(requests).toStrictEqual([
        "https://api.github.com/repos/owner/demo/releases/tags/v1.2.3",
      ]);
      expect(resolved).toMatchObject({
        url: urlOf("1.2.3", "linux-x64"),
        listed: pipe(
          PLATFORMS,
          Arr.map((platform) => [urlOf("1.2.3", platform), digestOf(platform)] as const),
          Rec.fromEntries,
        ),
      });
    }),
  );

  it.effect("takes the asset of this version from the lock without listing", () =>
    Effect.gen(function* readsTheLock() {
      const lock = {
        [urlOf("1.2.3", "darwin-arm64")]: digestOf("darwin-arm64"),
        [urlOf("1.2.3", "linux-x64")]: digestOf("linux-x64"),
      };
      const [resolved, requests] = yield* resolve(plannedFor("1.2.3"), lock, Option.none());

      expect(requests).toStrictEqual([]);
      expect(resolved).toMatchObject({ url: urlOf("1.2.3", "linux-x64"), listed: {} });
    }),
  );

  it.effect("follows the asset of another locked version when the release cannot be listed", () =>
    Effect.gen(function* followsTheLock() {
      const lock = { [urlOf("1.2.3", "linux-x64")]: digestOf("linux-x64") };
      const [resolved] = yield* resolve(plannedFor("1.3.0"), lock, Option.none());

      expect(resolved).toMatchObject({ url: urlOf("1.3.0", "linux-x64"), listed: {} });
    }),
  );
});

describe("resolveAsset without a listing", () => {
  it.effect("asks for assets when nothing lists or locks the asset", () =>
    Effect.gen(function* asksForAssets() {
      const [resolved] = yield* resolve(plannedFor("1.2.3"), {}, Option.none());

      expect(resolved).toStrictEqual(expect.stringContaining('list the asset in "assets"'));
    }),
  );

  it.effect("keeps a URL that assets names", () =>
    Effect.gen(function* keepsTheUrl() {
      const planned = { ...plannedFor("1.2.3"), url: Option.some("https://example.com/demo.tgz") };
      const [resolved, requests] = yield* resolve(planned, {}, Option.none());

      expect(requests).toStrictEqual([]);
      expect(resolved).toMatchObject({ url: "https://example.com/demo.tgz" });
    }),
  );
});
