import {
  Array as Arr,
  Config,
  Effect,
  Option,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";

import { checksFailed } from "#/errors.ts";
import type { VpToolsError } from "#/errors.ts";

import type { Lock } from "./lock.ts";
import { PLATFORMS, pickAsset } from "./pick-asset.ts";
import { releaseBase } from "./plan.ts";
import type { Planned } from "./plan.ts";

/**
 * A planned tool with the download URL chosen for it and the checksums its release listed for every
 * platform.
 * @internal
 */
export interface Resolved {
  readonly planned: Planned;
  readonly url: string;
  readonly listed: Lock;
}

/** One release asset as GitHub lists it, with its digest when published. */
interface Listed {
  readonly name: string;
  readonly url: string;
  readonly sha256: Option.Option<string>;
}

/**
 * Path separator used to take the last segment of a URL or repository name.
 * @hime5 vite-plus-adopt.resolve-asset.separator
 */
const SEPARATOR = "/";

/**
 * Pattern of a GitHub asset digest that carries a SHA-256.
 * @hime5 vite-plus-adopt.resolve-asset.sha256-digest
 */
const SHA256_DIGEST = /^sha256:(?<hex>[0-9a-f]{64})$/u;

/**
 * Pattern of a GitHub release download URL, capturing the repository, version and file.
 * @hime5 vite-plus-adopt.resolve-asset.release-url
 */
const RELEASE_URL =
  /^https:\/\/github\.com\/(?<repo>[^/]+\/[^/]+)\/releases\/download\/v(?<version>[^/]+)\/(?<file>[^/]+)$/u;

/**
 * Base of the GitHub REST API for repositories.
 * @hime5 vite-plus-adopt.resolve-asset.api
 */
const API = "https://api.github.com/repos";

/** Decodes one asset of a GitHub release response. */
const AssetSchema = Schema.Struct({
  name: Schema.String,
  browser_download_url: Schema.String,
  digest: Schema.String.pipe(Schema.NullOr, Schema.optional),
});

/** Decodes the asset list of a GitHub release response. */
const ReleaseSchema = Schema.Struct({ assets: Schema.Array(AssetSchema) });

/** Last path segment of a download URL. */
const fileOf = (url: string): string =>
  pipe(
    Str.split(SEPARATOR)(url),
    Arr.last,
    Option.getOrElse(() => url),
  );

/** Names an asset file may carry for a tool: its commands and the repository name. */
const namesOf = ({ name, bins }: Planned): readonly string[] => [
  ...bins,
  pipe(
    Str.split(SEPARATOR)(name),
    Arr.last,
    Option.getOrElse(() => name),
  ),
];

/** Chooses the URL whose file fits a platform and the tool's names. */
const pickFrom = (
  planned: Planned,
  platform: string,
  urls: readonly string[],
): Option.Option<string> => {
  const byFile = pipe(
    urls,
    Arr.map((url) => [fileOf(url), url] as const),
    Rec.fromEntries,
  );
  return pipe(
    pickAsset(platform, namesOf(planned), Rec.keys(byFile)),
    Option.flatMap((file) => Rec.get(byFile, file)),
  );
};

/** Finds an asset of the planned version already pinned in the lock, so no API call is needed. */
const lockedOfThisVersion = (planned: Planned, lock: Lock): Option.Option<string> => {
  const prefix = `${releaseBase(planned.name, planned.version)}/`;
  const urls = pipe(Rec.keys(lock), Arr.filter(Str.startsWith(prefix)));
  return pickFrom(planned, planned.platform, urls);
};

/** Extracts the hex checksum from a GitHub digest string, if it is SHA-256. */
const sha256Of = (digest: string | null | undefined): Option.Option<string> =>
  pipe(
    Option.fromNullishOr(digest),
    Option.flatMap((value) => Option.fromNullishOr(SHA256_DIGEST.exec(value))),
    Option.flatMap(({ groups }) => Option.fromNullishOr(groups)),
    Option.flatMap(({ hex }) => Option.fromNullishOr(hex)),
  );

/** Turns a decoded release asset into a listed asset. */
const listedOf = (asset: typeof AssetSchema.Type): Listed => ({
  name: asset.name,
  url: asset.browser_download_url,
  sha256: sha256Of(asset.digest),
});

/**
 * GitHub token from GITHUB_TOKEN or GH_TOKEN, so API calls avoid anonymous rate limits.
 * @hime5 vite-plus-adopt.resolve-asset.token
 */
const tokenOf: Effect.Effect<Option.Option<string>> = Effect.gen(function* token() {
  const github = yield* Config.option(Config.NonEmptyString("GITHUB_TOKEN"));
  const gh = yield* Config.option(Config.NonEmptyString("GH_TOKEN"));
  return Option.orElse(github, () => gh);
}).pipe(Effect.orElseSucceed(() => Option.none()));

/** Fetches the assets of the tool's tagged release from GitHub. */
const listRelease = ({
  name,
  version,
}: Planned): Effect.Effect<readonly Listed[], string, HttpClient.HttpClient> =>
  Effect.gen(function* list() {
    const client = yield* HttpClient.HttpClient;
    const token = yield* tokenOf;
    const request = pipe(
      HttpClientRequest.get(`${API}/${name}/releases/tags/v${version}`),
      HttpClientRequest.acceptJson,
      HttpClientRequest.setHeader("user-agent", "vpa"),
      (base) =>
        Option.match(token, {
          onNone: () => base,
          onSome: (value) => HttpClientRequest.bearerToken(base, value),
        }),
    );
    const response = yield* client.pipe(HttpClient.filterStatusOk).execute(request);
    const release = yield* HttpClientResponse.schemaBodyJson(ReleaseSchema)(response);
    return pipe(release.assets, Arr.map(listedOf));
  }).pipe(
    Effect.mapError(
      (cause) => `listing the assets of ${name} v${version} failed: ${String(cause)}`,
    ),
  );

/** Download URLs of listed assets. */
const urlsOf = (assets: readonly Listed[]): readonly string[] =>
  pipe(
    assets,
    Arr.map(({ url }) => url),
  );

/** Checksum GitHub published for the asset at a URL. */
const shaOf = (assets: readonly Listed[], url: string): Option.Option<string> =>
  pipe(
    assets,
    Arr.findFirst((asset) => asset.url === url),
    Option.flatMap(({ sha256 }) => sha256),
  );

/** Checksums of the assets that every supported platform would pick, to pin them all at once. */
const listedLock = (planned: Planned, assets: readonly Listed[]): Lock => {
  const urls = urlsOf(assets);
  return pipe(
    PLATFORMS,
    Arr.flatMap((platform) => Option.toArray(pickFrom(planned, platform, urls))),
    Arr.flatMap((url) =>
      shaOf(assets, url).pipe(
        Option.map((sha256) => [url, sha256] as const),
        Option.toArray,
      ),
    ),
    Rec.fromEntries,
  );
};

/** Parts of a GitHub release download URL. */
interface ReleaseUrl {
  readonly repo: string;
  readonly version: string;
  readonly file: string;
}

/** Splits a URL into repository, version and file when it is a release download. */
const releaseUrlOf = (url: string): Option.Option<ReleaseUrl> =>
  pipe(
    Option.fromNullishOr(RELEASE_URL.exec(url)),
    Option.flatMap(({ groups }) => Option.fromNullishOr(groups)),
    Option.flatMap(({ repo, version, file }) =>
      Option.all({
        repo: Option.fromNullishOr(repo),
        version: Option.fromNullishOr(version),
        file: Option.fromNullishOr(file),
      }),
    ),
  );

/** Rewrites a pinned asset URL of another version of the same tool to the planned version. */
const followed =
  (planned: Planned) =>
  ({ repo, version, file }: ReleaseUrl): Option.Option<string> =>
    Option.liftPredicate(
      `${releaseBase(planned.name, planned.version)}/${Str.replaceAll(version, planned.version)(file)}`,
      () => repo === planned.name && version !== planned.version,
    );

/** Candidate URLs for the planned version derived from assets of other versions in the lock. */
const otherVersions = (planned: Planned, lock: Lock): readonly string[] =>
  pipe(
    Rec.keys(lock),
    Arr.flatMap((url) => releaseUrlOf(url).pipe(Option.flatMap(followed(planned)), Option.toArray)),
    Arr.dedupe,
  );

/**
 * Falls back to an asset name pinned for another version when the release cannot be listed, failing
 * with advice when none exists.
 */
const followOtherVersion =
  (planned: Planned, lock: Lock) =>
  (reason: string): Effect.Effect<Resolved, VpToolsError> =>
    pipe(
      pickFrom(planned, planned.platform, otherVersions(planned, lock)),
      Option.match({
        onNone: () =>
          Effect.fail(
            checksFailed(
              `${reason}, and vpa-lock.json has no asset of another version to follow; list the asset in "assets" in vite.config.ts`,
            ),
          ),
        onSome: (url) => Effect.succeed<Resolved>({ planned, url, listed: {} }),
      }),
    );

/**
 * Chooses the platform's asset from the listed release and pins every platform's checksum, failing
 * when none fits.
 */
const pickListed =
  (planned: Planned) =>
  (assets: readonly Listed[]): Effect.Effect<Resolved, VpToolsError> =>
    pipe(
      pickFrom(planned, planned.platform, urlsOf(assets)),
      Option.match({
        onNone: () =>
          Effect.fail(
            checksFailed(
              `no asset of ${planned.name} v${planned.version} fits ${planned.platform}; list it in "assets" in vite.config.ts`,
            ),
          ),
        onSome: (url) =>
          Effect.succeed<Resolved>({ planned, url, listed: listedLock(planned, assets) }),
      }),
    );

/**
 * Resolves the asset from the GitHub release, falling back to the lock's other versions on failure.
 */
const fromRelease = (
  planned: Planned,
  lock: Lock,
): Effect.Effect<Resolved, VpToolsError, HttpClient.HttpClient> =>
  listRelease(planned).pipe(
    Effect.matchEffect({
      onFailure: followOtherVersion(planned, lock),
      onSuccess: pickListed(planned),
    }),
  );

/**
 * Chooses a download URL for a planned tool from its fixed URL, the lock or the GitHub release.
 * @internal
 */
export const resolveAsset =
  (lock: Lock) =>
  (planned: Planned): Effect.Effect<Resolved, VpToolsError, HttpClient.HttpClient> => {
    const fixed = Option.orElse(planned.url, () => lockedOfThisVersion(planned, lock));
    if (Option.isSome(fixed)) {
      return Effect.succeed({ planned, url: fixed.value, listed: {} });
    }
    return fromRelease(planned, lock);
  };
