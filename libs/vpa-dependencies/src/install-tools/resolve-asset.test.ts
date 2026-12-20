import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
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
import { constantFrom, integer, record } from "fast-check";

import type { Lock } from "./lock.ts";
import type { Planned } from "./plan.ts";
import { resolveAsset } from "./resolve-asset.ts";

/** @hime5 vpa-dependencies.test.resolve-asset.runs */
const RUNS = 100;

/** @hime5 vpa-dependencies.test.resolve-asset.authority */
const AUTHORITY = "libs/vpa-dependencies/AGENTS.md and masseater/masseater.dev#2281";

/** @hime5 vpa-dependencies.test.resolve-asset.forbidden-status */
const FORBIDDEN = 403;

/** @hime5 vpa-dependencies.test.resolve-asset.digest-length */
const DIGEST_LENGTH = 64;

/** @hime5 vpa-dependencies.test.resolve-asset.zero */
const ZERO = 0;

/** @hime5 vpa-dependencies.test.resolve-asset.one */
const ONE = 1;

/** @hime5 vpa-dependencies.test.resolve-asset.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 vpa-dependencies.test.resolve-asset.max-version */
const MAX_VERSION = 15;

/** @hime5 vpa-dependencies.test.resolve-asset.previous-version */
const PREVIOUS_VERSION = "0.9.0";

/** @hime5 vpa-dependencies.test.resolve-asset.platforms */
const SUPPORTED_PLATFORMS: readonly string[] = [
  "linux-x64",
  "linux-arm64",
  "darwin-x64",
  "darwin-arm64",
  "win32-x64",
];

/** @hime5 vpa-dependencies.test.resolve-asset.platform-suffixes */
const SUFFIXES: Readonly<Record<string, string>> = {
  "linux-x64": "linux-amd64.tar.gz",
  "linux-arm64": "linux-arm64.tar.gz",
  "darwin-x64": "darwin-amd64.tar.gz",
  "darwin-arm64": "darwin-arm64.tar.gz",
  "win32-x64": "windows-amd64.zip",
};

/** @hime5 vpa-dependencies.test.resolve-asset.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

/** @hime5 vpa-dependencies.test.resolve-asset.plan */
interface ResolvePlan {
  readonly repo: string;
  readonly version: string;
  readonly platform: string;
  readonly scenario: "explicit-url" | "locked-same" | "listed-api" | "locked-other" | "missing";
}

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkField = ({ observations, checkpoint, law, expected }: FieldCheck): Verdict =>
  differs(checkpoint, law, observedAt(observations, checkpoint), expected) ?? pass;

const digestOf = (platform: string): string =>
  pipe(
    SUPPORTED_PLATFORMS,
    Arr.findFirstIndex((known) => known === platform),
    Option.getOrElse(() => DIGEST_LENGTH),
    String,
    (digit) => Str.padEnd(DIGEST_LENGTH, "f")(digit),
  );

const urlOf = (repo: string, version: string, platform: string): string =>
  `https://github.com/${repo}/releases/download/v${version}/demo-${version}-${Rec.get(SUFFIXES, platform).pipe(Option.getOrElse(() => platform))}`;

/** @hime5 vpa-dependencies.test.resolve-asset.version-arb */
const versionArb = record({
  major: integer({ min: ONE, max: MAX_VERSION }),
  minor: integer({ min: ZERO, max: MAX_VERSION }),
  patch: integer({ min: ZERO, max: MAX_VERSION }),
}).map(({ major, minor, patch }) => `${String(major)}.${String(minor)}.${String(patch)}`);

const plannedFor = (plan: ResolvePlan): Planned => {
  const explicitUrl = Option.liftPredicate(
    `https://example.com/demo-${plan.version}.tgz`,
    () => plan.scenario === "explicit-url",
  );
  return {
    name: plan.repo,
    version: plan.version,
    platform: plan.platform,
    url: explicitUrl,
    bins: ["demo"],
  };
};

const lockFor = (plan: ResolvePlan): Lock => {
  if (plan.scenario === "locked-same") {
    return { [urlOf(plan.repo, plan.version, plan.platform)]: digestOf(plan.platform) };
  }
  if (plan.scenario === "locked-other") {
    return { [urlOf(plan.repo, PREVIOUS_VERSION, plan.platform)]: digestOf(plan.platform) };
  }
  return {};
};

const releaseFor = (plan: ResolvePlan): Option.Option<unknown> => {
  if (plan.scenario !== "listed-api") {
    return Option.none();
  }
  return Option.some({
    assets: [
      {
        name: "checksums.txt",
        browser_download_url: urlOf(plan.repo, plan.version, "checksums.txt"),
      },
      ...pipe(
        SUPPORTED_PLATFORMS,
        Arr.map((plat) => ({
          name: `demo-${plat}`,
          browser_download_url: urlOf(plan.repo, plan.version, plat),
          digest: `sha256:${digestOf(plat)}`,
        })),
      ),
    ],
  });
};

const runResolve = (plan: ResolvePlan): Effect.Effect<unknown> =>
  Effect.gen(function* run() {
    const requests = yield* Ref.make<readonly string[]>([]);
    const release = releaseFor(plan);
    const handle = (
      request: HttpClientRequest.HttpClientRequest,
    ): Effect.Effect<HttpClientResponse.HttpClientResponse> => {
      const response = Option.match(release, {
        onNone: () => new Response("forbidden", { status: FORBIDDEN }),
        onSome: (json) => Response.json(json),
      });
      return Ref.update(requests, (urls) => [...urls, request.url]).pipe(
        Effect.as(HttpClientResponse.fromWeb(request, response)),
      );
    };
    const result = yield* resolveAsset(lockFor(plan))(plannedFor(plan)).pipe(
      Effect.provideService(HttpClient.HttpClient, HttpClient.make(handle)),
      Effect.provideService(ConfigProvider.ConfigProvider, ConfigProvider.fromEnvRecord({})),
      Effect.match({
        onFailure: (error) => ({
          kind: "err",
          mentionsAssets: Str.includes('list the asset in "assets"')(error.message),
        }),
        onSuccess: (resolved) => ({
          kind: "ok",
          url: resolved.url,
          listedCount: Rec.keys(resolved.listed).length,
        }),
      }),
    );
    return { ...result, requests: yield* Ref.get(requests) };
  });

oracleProperty({
  id: "vpa-dependencies.resolve-asset.precedence",
  owns: ["src/install-tools/resolve-asset.ts#resolveAsset"],
  law: {
    statement:
      "resolveAsset resolves in strict precedence order: explicit planned.url (no HTTP), same-version lock entry (no HTTP), GitHub release API listing (pinning every supported platform digest), fallback to another locked version when listing fails, and otherwise fails instructing the user to list the asset.",
    authority: AUTHORITY,
    limits: "Evaluated with an in-memory HttpClient across all five supported platforms.",
  },
  histories: {
    arbitrary: record({
      repo: constantFrom("owner/demo", "acme/demo"),
      version: versionArb,
      platform: constantFrom(...SUPPORTED_PLATFORMS),
      scenario: constantFrom(
        "explicit-url",
        "locked-same",
        "listed-api",
        "locked-other",
        "missing",
      ),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    const targetUrl = urlOf(plan.repo, plan.version, plan.platform);
    if (plan.scenario === "explicit-url") {
      return {
        kind: "ok",
        url: `https://example.com/demo-${plan.version}.tgz`,
        requests: [],
        listedCount: ZERO,
      };
    }
    if (plan.scenario === "locked-same") {
      return { kind: "ok", url: targetUrl, requests: [], listedCount: ZERO };
    }
    if (plan.scenario === "listed-api") {
      return {
        kind: "ok",
        url: targetUrl,
        requests: [`https://api.github.com/repos/${plan.repo}/releases/tags/v${plan.version}`],
        listedCount: SUPPORTED_PLATFORMS.length,
      };
    }
    if (plan.scenario === "locked-other") {
      return {
        kind: "ok",
        url: targetUrl,
        requests: [`https://api.github.com/repos/${plan.repo}/releases/tags/v${plan.version}`],
        listedCount: ZERO,
      };
    }
    return {
      kind: "err",
      requests: [`https://api.github.com/repos/${plan.repo}/releases/tags/v${plan.version}`],
      mentionsAssets: true,
    };
  },
  driver: (plan, observe) =>
    runResolve(plan).pipe(
      Effect.tap((outcome) =>
        Effect.sync(() => {
          observe("outcome", outcome);
        }),
      ),
      Effect.asVoid,
      Effect.runPromise,
    ),
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "outcome",
      law: "resolveAsset follows precedence and lock/listing contract",
      expected,
    }),
});
