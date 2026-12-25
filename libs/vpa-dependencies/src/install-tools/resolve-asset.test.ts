import { differs, oracleProperty, pass } from "@tanstack/oracles";
import {
  Array as Arr,
  Cause,
  ConfigProvider,
  Effect,
  Exit,
  Fiber,
  Function as Fn,
  Option,
  Record as Rec,
  Ref,
  String as Str,
  pipe,
} from "effect";
import { Headers, HttpClient, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";
import { constantFrom, record } from "fast-check";

import type { Lock } from "./lock.ts";
import type { Planned } from "./plan.ts";
import { knownAsset, releasedAsset } from "./resolve-asset.ts";
import type { Resolved } from "./resolve-asset.ts";

/** @hime5 vpa-dependencies.test.resolve-asset.runs */
const RUNS = 200;

/** @hime5 vpa-dependencies.test.resolve-asset.authority */
const AUTHORITY =
  "libs/vpa-dependencies/skills/install-cli-tools/SKILL.md, section A GitHub release";

/** @hime5 vpa-dependencies.test.resolve-asset.forbidden-status */
const FORBIDDEN = 403;

/** @hime5 vpa-dependencies.test.resolve-asset.digest-length */
const DIGEST_LENGTH = 64;

/** @hime5 vpa-dependencies.test.resolve-asset.seed */
const SEED = 1;

/** @hime5 vpa-dependencies.test.resolve-asset.suffixes */
const SUFFIXES = {
  "linux-x64": "linux-amd64.tar.gz",
  "linux-arm64": "linux-arm64.tar.gz",
  "darwin-x64": "darwin-amd64.tar.gz",
  "darwin-arm64": "darwin-arm64.tar.gz",
  "win32-x64": "windows-amd64.zip",
};

/** @hime5 vpa-dependencies.test.resolve-asset.platforms */
const PLATFORMS = Rec.keys(SUFFIXES);

/** @hime5 vpa-dependencies.test.resolve-asset.without-digest */
const WITHOUT_DIGEST = "darwin-x64";

/** @hime5 vpa-dependencies.test.resolve-asset.environments */
const ENVIRONMENTS: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "": {},
  "Bearer actions": { GITHUB_TOKEN: "actions", GH_TOKEN: "person" },
  "Bearer person": { GITHUB_TOKEN: "", GH_TOKEN: "person" },
};

/** @hime5 vpa-dependencies.test.resolve-asset.authorizations */
const AUTHORIZATIONS = Rec.keys(ENVIRONMENTS);

/** @hime5 vpa-dependencies.test.resolve-asset.plan */
interface Plan {
  readonly repo: string;
  readonly version: string;
  readonly platform: keyof typeof SUFFIXES;
  readonly authorization: string;
  readonly known: "address" | "lock" | "older versions" | "nothing";
  readonly release: "listed" | "refused" | "unreadable" | "without this platform";
}

const digestOf = (platform: string): string =>
  pipe(Str.replaceAll(/[^a-f0-9]/gu, "")(platform), Str.padEnd(DIGEST_LENGTH, "f"));

const urlIn = ({ repo }: Plan, version: string, file: string): string =>
  `https://github.com/${repo}/releases/download/v${version}/${file}`;

const urlOf = (plan: Plan, platform: keyof typeof SUFFIXES): string =>
  urlIn(plan, plan.version, `demo-${plan.version}-${SUFFIXES[platform]}`);

const fixedUrl = (plan: Plan): Option.Option<string> =>
  Option.liftPredicate("https://example.com/demo.tgz", () => plan.known === "address");

const lockOf = (plan: Plan): Lock => {
  const suffix = SUFFIXES[plan.platform];
  const older = {
    [urlIn(plan, "0.9.0", `demo-v0.9.0-${suffix}`)]: digestOf("a"),
    [urlIn(plan, "0.10.0", `demo_0.10.0_${suffix}`)]: digestOf("b"),
    [`https://github.com/other/demo/releases/download/v${plan.version}/demo-${suffix}`]:
      digestOf("d"),
  };
  const locks: Readonly<Record<Plan["known"], Lock>> = {
    address: older,
    lock: { ...older, [urlOf(plan, plan.platform)]: digestOf(plan.platform) },
    "older versions": older,
    nothing: {},
  };
  return locks[plan.known];
};

const assetText =
  (plan: Plan) =>
  (platform: keyof typeof SUFFIXES): string => {
    const name = `demo-${plan.version}-${SUFFIXES[platform]}`;
    if (platform === WITHOUT_DIGEST) {
      return `{ "name": "${name}", "digest": null }`;
    }
    return `{ "name": "${name}", "digest": "sha256:${digestOf(platform)}" }`;
  };

const responseTo = (plan: Plan): Response => {
  if (plan.release === "refused") {
    return new Response("rate limit exceeded", { status: FORBIDDEN });
  }
  if (plan.release === "unreadable") {
    return Response.json({ message: "moved" });
  }
  const assets = pipe(
    PLATFORMS,
    Arr.filter((platform) => plan.release === "listed" || platform !== plan.platform),
    Arr.map(assetText(plan)),
    Arr.append(`{ "name": "checksums.txt", "digest": "sha256:${digestOf("e")}" }`),
    Arr.append(`{ "name": "demo-${plan.version}.tar.gz", "digest": "md5:0" }`),
    Arr.join(", "),
  );
  return new Response(`{ "assets": [${assets}] }`);
};

const pinsOf = (plan: Plan): Lock =>
  pipe(
    PLATFORMS,
    Arr.filter((platform) => platform !== WITHOUT_DIGEST),
    Arr.map((platform) => [urlOf(plan, platform), digestOf(platform)] as const),
    Rec.fromEntries,
  );

/** @hime5 vpa-dependencies.test.resolve-asset.asked */
interface Asked {
  readonly url: string;
  readonly authorization: string;
}

const resolve = (
  planned: Planned,
  lock: Lock,
): Effect.Effect<Resolved, Effect.Error<ReturnType<typeof releasedAsset>>, HttpClient.HttpClient> =>
  Option.match(knownAsset(planned, lock), {
    onNone: () => releasedAsset(planned, lock),
    onSome: Effect.succeed,
  });

const phrasesOf = ({ release, repo, version, platform }: Plan): readonly string[] => {
  const refused = [
    `listing the assets of ${repo} v${version} failed: `,
    'list the asset in "assets" in vite.config.ts',
  ];
  if (release === "refused") {
    return [...refused, String(FORBIDDEN)];
  }
  if (release === "unreadable") {
    return refused;
  }
  return [`no asset of ${repo} v${version} fits ${platform}`, '"assets" in vite.config.ts'];
};

const saidOf =
  (plan: Plan) =>
  (message: string): readonly string[] =>
    pipe(
      phrasesOf(plan),
      Arr.filter((phrase) => Str.includes(phrase)(message)),
    );

const outcomeOf = (plan: Plan): Effect.Effect<unknown> =>
  Effect.gen(function* run() {
    const requests = yield* Ref.make<readonly Asked[]>([]);
    const handle = (
      request: HttpClientRequest.HttpClientRequest,
    ): Effect.Effect<HttpClientResponse.HttpClientResponse> => {
      const authorization = Headers.get(request.headers, "authorization").pipe(
        Option.getOrElse(() => ""),
      );
      const asked: Asked = { url: request.url, authorization };
      const response = HttpClientResponse.fromWeb(request, responseTo(plan));
      return Ref.update(requests, Arr.append(asked)).pipe(Effect.as(response));
    };
    const environment = pipe(
      Rec.get(ENVIRONMENTS, plan.authorization),
      Option.getOrElse(() => ({})),
    );
    const planned: Planned = {
      name: plan.repo,
      version: plan.version,
      platform: plan.platform,
      url: fixedUrl(plan),
      sha256: Option.none(),
      bins: ["demo"],
    };
    const fiber = yield* Effect.suspend(() => resolve(planned, lockOf(plan))).pipe(
      Effect.provideService(HttpClient.HttpClient, HttpClient.make(handle)),
      Effect.provideService(
        ConfigProvider.ConfigProvider,
        ConfigProvider.fromEnvRecord(environment),
      ),
      Effect.forkChild,
    );
    const exit = yield* Fiber.await(fiber);
    const asked = yield* Ref.get(requests);
    const result = Exit.match(exit, {
      onSuccess: Fn.identity,
      onFailure: (cause): unknown => ({ failure: pipe(cause, Cause.pretty, saidOf(plan)) }),
    });
    return { result, asked };
  });

const listedResult = (plan: Plan): unknown => {
  if (plan.release === "listed") {
    return { url: urlOf(plan, plan.platform), listed: pinsOf(plan) };
  }
  if (plan.release !== "without this platform" && plan.known === "older versions") {
    const file = `demo_${plan.version}_${SUFFIXES[plan.platform]}`;
    return { url: urlIn(plan, plan.version, file), listed: {} };
  }
  return { failure: phrasesOf(plan) };
};

oracleProperty({
  id: "vpa-dependencies.resolve-asset.precedence",
  owns: [
    "src/install-tools/resolve-asset.ts#knownAsset",
    "src/install-tools/resolve-asset.ts#releasedAsset",
  ],
  law: {
    statement:
      "The archive of a tool is the address in its settings, else the one vpa-lock.json pins for this version and platform, both without a request. Otherwise one request lists the release, and every digest it shows for the archive of a supported platform is handed back to be pinned. Only when the listing fails is the name of the other version of this tool in the lock with the highest numbers followed. A release without an archive for the platform fails.",
    authority: AUTHORITY,
    limits: "Evaluated with an HTTP client in memory that answers with one release.",
  },
  histories: {
    arbitrary: record({
      repo: constantFrom("owner/demo", "acme/toolbox"),
      version: constantFrom("1.2.3", "0.11.0", "2.0.0-beta.1", "1.0.0+build.5"),
      platform: constantFrom(...PLATFORMS),
      authorization: constantFrom(...AUTHORIZATIONS),
      known: constantFrom("address", "lock", "older versions", "nothing"),
      release: constantFrom("listed", "refused", "unreadable", "without this platform"),
    }),
    runs: RUNS,
    fixedSeeds: [SEED],
  },
  model: (plan) => {
    if (plan.known === "address") {
      return { result: { url: "https://example.com/demo.tgz", listed: {} }, asked: [] };
    }
    if (plan.known === "lock") {
      return { result: { url: urlOf(plan, plan.platform), listed: {} }, asked: [] };
    }
    const url = `https://api.github.com/repos/${plan.repo}/releases/tags/v${plan.version}`;
    return { result: listedResult(plan), asked: [{ url, authorization: plan.authorization }] };
  },
  driver: (plan, observe) =>
    outcomeOf(plan).pipe(
      Effect.tap((outcome) =>
        Effect.sync(() => {
          observe("outcome", outcome);
        }),
      ),
      Effect.asVoid,
      Effect.runPromise,
    ),
  check: (_plan, observations, expected) =>
    differs("outcome", "the archive comes from the first source that knows it", observations, [
      { checkpoint: "outcome", value: expected },
    ]) ?? pass,
});
