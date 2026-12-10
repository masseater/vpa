import {
  Array as Arr,
  Config,
  Effect,
  Option,
  Predicate,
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
 * @hime5 vite-plus-adopt.resolve-asset.resolved
 * @internal
 */
export interface Resolved {
  readonly planned: Planned;
  readonly url: string;
  readonly listed: Lock;
}

/** @hime5 vite-plus-adopt.resolve-asset.listed */
interface Listed {
  readonly name: string;
  readonly url: string;
  readonly sha256: Option.Option<string>;
}

/** @hime5 vite-plus-adopt.resolve-asset.separator */
const SEPARATOR = "/";

/** @hime5 vite-plus-adopt.resolve-asset.sha256-prefix */
const SHA256_PREFIX = "sha256:";

/** @hime5 vite-plus-adopt.resolve-asset.sha256-hex */
const SHA256_HEX = /^[0-9a-f]{64}$/u;

/** @hime5 vite-plus-adopt.resolve-asset.github-host */
const GITHUB_HOST = "github.com";

/** @hime5 vite-plus-adopt.resolve-asset.https-protocol */
const HTTPS_PROTOCOL = "https:";

/** @hime5 vite-plus-adopt.resolve-asset.tag-prefix */
const TAG_PREFIX = "v";

/** @hime5 vite-plus-adopt.resolve-asset.release-segment-count */
const RELEASE_SEGMENT_COUNT = 7;

/** @hime5 vite-plus-adopt.resolve-asset.api */
const API = "https://api.github.com/repos";

/** @hime5 vite-plus-adopt.resolve-asset.asset-schema */
const AssetSchema = Schema.Struct({
  name: Schema.String,
  browser_download_url: Schema.String,
  digest: Schema.String.pipe(Schema.NullOr, Schema.optional),
});

/** @hime5 vite-plus-adopt.resolve-asset.release-schema */
const ReleaseSchema = Schema.Struct({ assets: Schema.Array(AssetSchema) });

const fileOf = (url: string): string =>
  pipe(
    Str.split(SEPARATOR)(url),
    Arr.last,
    Option.getOrElse(() => url),
  );

const namesOf = ({ name, bins }: Planned): readonly string[] => [
  ...bins,
  pipe(
    Str.split(SEPARATOR)(name),
    Arr.last,
    Option.getOrElse(() => name),
  ),
];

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

const lockedOfThisVersion = (planned: Planned, lock: Lock): Option.Option<string> => {
  const prefix = `${releaseBase(planned.name, planned.version)}/`;
  const urls = pipe(Rec.keys(lock), Arr.filter(Str.startsWith(prefix)));
  return pickFrom(planned, planned.platform, urls);
};

const sha256Of = (digest: string | null | undefined): Option.Option<string> =>
  pipe(
    Option.fromNullishOr(digest),
    Option.filter(Str.startsWith(SHA256_PREFIX)),
    Option.map(Str.slice(SHA256_PREFIX.length)),
    Option.filter((hex) => SHA256_HEX.test(hex)),
  );

const listedOf = (asset: typeof AssetSchema.Type): Listed => ({
  name: asset.name,
  url: asset.browser_download_url,
  sha256: sha256Of(asset.digest),
});

/** @hime5 vite-plus-adopt.resolve-asset.token */
const tokenOf: Effect.Effect<Option.Option<string>> = Effect.gen(function* token() {
  const github = yield* Config.option(Config.NonEmptyString("GITHUB_TOKEN"));
  const gh = yield* Config.option(Config.NonEmptyString("GH_TOKEN"));
  return Option.orElse(github, () => gh);
}).pipe(Effect.orElseSucceed(() => Option.none()));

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

const urlsOf = (assets: readonly Listed[]): readonly string[] =>
  pipe(
    assets,
    Arr.map(({ url }) => url),
  );

const shaOf = (assets: readonly Listed[], url: string): Option.Option<string> =>
  pipe(
    assets,
    Arr.findFirst((asset) => asset.url === url),
    Option.flatMap(({ sha256 }) => sha256),
  );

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

/** @hime5 vite-plus-adopt.resolve-asset.release-url-type */
interface ReleaseUrl {
  readonly repo: string;
  readonly version: string;
  readonly file: string;
}

const parseUrl = Option.liftThrowable((raw: string): URL => new URL(raw));

const isNonEmptyPart = (part: string | undefined): part is string =>
  Predicate.isNotUndefined(part) && Str.isNonEmpty(part);

const isReleaseRoute = (route: {
  readonly length: number;
  readonly leading: string | undefined;
  readonly releases: string | undefined;
  readonly download: string | undefined;
}): boolean =>
  route.length === RELEASE_SEGMENT_COUNT &&
  route.leading === "" &&
  route.releases === "releases" &&
  route.download === "download";

const decodeReleaseParts = (parts: {
  readonly owner: string | undefined;
  readonly name: string | undefined;
  readonly tag: string | undefined;
  readonly file: string | undefined;
}): Option.Option<ReleaseUrl> => {
  if (
    !isNonEmptyPart(parts.owner) ||
    !isNonEmptyPart(parts.name) ||
    !isNonEmptyPart(parts.tag) ||
    !Str.startsWith(TAG_PREFIX)(parts.tag) ||
    !isNonEmptyPart(parts.file)
  ) {
    return Option.none();
  }
  const version = Str.slice(TAG_PREFIX.length)(parts.tag);
  return Option.liftPredicate(
    { repo: `${parts.owner}/${parts.name}`, version, file: parts.file },
    ({ version: value }) => Str.isNonEmpty(value),
  );
};

const parseReleasePath = (pathname: string): Option.Option<ReleaseUrl> => {
  const parts = Str.split(SEPARATOR)(pathname);
  const [leading, owner, name, releases, download, tag, file] = parts;
  if (!isReleaseRoute({ length: parts.length, leading, releases, download })) {
    return Option.none();
  }
  return decodeReleaseParts({ owner, name, tag, file });
};

const releaseUrlOf = (url: string): Option.Option<ReleaseUrl> =>
  pipe(
    parseUrl(url),
    Option.filter(
      (parsed) =>
        parsed.protocol === HTTPS_PROTOCOL &&
        parsed.hostname === GITHUB_HOST &&
        parsed.port === "" &&
        parsed.username === "" &&
        parsed.password === "" &&
        parsed.search === "" &&
        parsed.hash === "",
    ),
    Option.flatMap((parsed) => parseReleasePath(parsed.pathname)),
  );

const followed =
  (planned: Planned) =>
  ({ repo, version, file }: ReleaseUrl): Option.Option<string> =>
    Option.liftPredicate(
      `${releaseBase(planned.name, planned.version)}/${Str.replaceAll(version, planned.version)(file)}`,
      () => repo === planned.name && version !== planned.version,
    );

const otherVersions = (planned: Planned, lock: Lock): readonly string[] =>
  pipe(
    Rec.keys(lock),
    Arr.flatMap((url) => releaseUrlOf(url).pipe(Option.flatMap(followed(planned)), Option.toArray)),
    Arr.dedupe,
  );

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

/** @internal */
export const resolveAsset =
  (lock: Lock) =>
  (planned: Planned): Effect.Effect<Resolved, VpToolsError, HttpClient.HttpClient> => {
    const fixed = Option.orElse(planned.url, () => lockedOfThisVersion(planned, lock));
    if (Option.isSome(fixed)) {
      return Effect.succeed({ planned, url: fixed.value, listed: {} });
    }
    return fromRelease(planned, lock);
  };
