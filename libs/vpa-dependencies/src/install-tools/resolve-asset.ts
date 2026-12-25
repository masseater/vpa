import { afterPrefix, baseName, parent, reasonOf } from "@r_masseater/quinvaro";
import { checksFailed } from "@r_masseater/vpa";
import { fetchBytes } from "@r_masseater/vpa/download";
import {
  Array as Arr,
  Config,
  Effect,
  Option,
  Order,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { HttpClientRequest } from "effect/http";
import type { HttpClient } from "effect/http";

import type { Lock } from "./lock.ts";
import { PLATFORMS, pickAsset } from "./pick-asset.ts";
import { releaseBase } from "./plan.ts";
import type { Planned } from "./plan.ts";

type VpaError = ReturnType<typeof checksFailed>;

/**
 * @hime5 vpa-dependencies.resolve-asset.resolved
 * @internal
 */
export interface Resolved {
  readonly url: string;
  readonly listed: Lock;
}

/** @hime5 vpa-dependencies.resolve-asset.sha256-digest */
const SHA256_DIGEST = /^sha256:(?=[0-9a-f]{64}$)/u;

/** @hime5 vpa-dependencies.resolve-asset.api */
const API = "https://api.github.com/repos";

/** @hime5 vpa-dependencies.resolve-asset.asset-schema */
const AssetSchema = Schema.Struct({
  name: Schema.String,
  digest: Schema.String.pipe(Schema.NullOr, Schema.optional),
});

type Asset = typeof AssetSchema.Type;

/** @hime5 vpa-dependencies.resolve-asset.release-schema */
const ReleaseSchema = Schema.Struct({ assets: Schema.Array(AssetSchema) }).pipe(
  Schema.fromJsonString,
);

/** @hime5 vpa-dependencies.resolve-asset.between-numbers */
const BETWEEN_NUMBERS = /\D+/u;

const numbersIn = (version: string): readonly number[] =>
  pipe(Str.split(BETWEEN_NUMBERS)(version), Arr.map(Number));

const newestFirst = Order.flip(Order.mapInput(Order.Array(Order.Number), numbersIn));

const pickFor = (
  { name, bins }: Planned,
  platform: string,
  files: readonly string[],
): Option.Option<string> => pickAsset(platform, [...bins, baseName(name)], files);

const urlOf = ({ name, version }: Planned, file: string): string =>
  `${releaseBase(name, version)}/${file}`;

const lockedFiles = (
  { name }: Planned,
  lock: Lock,
): Readonly<Record<string, readonly string[]>> => {
  const afterBase = afterPrefix(releaseBase(name, ""));
  return pipe(
    Rec.keys(lock),
    Arr.map(afterBase),
    Arr.getSomes,
    Arr.groupBy(parent),
    Rec.map(Arr.map(baseName)),
  );
};

const lockedUrl = (planned: Planned, lock: Lock): Option.Option<string> =>
  pipe(
    Rec.get(lockedFiles(planned, lock), planned.version),
    Option.flatMap((files) => pickFor(planned, planned.platform, files)),
    Option.map((file) => urlOf(planned, file)),
  );

/** @internal */
export const knownAsset = (planned: Planned, lock: Lock): Option.Option<Resolved> =>
  pipe(
    Option.orElse(planned.url, () => lockedUrl(planned, lock)),
    Option.map((url) => ({ url, listed: {} })),
  );

/** @hime5 vpa-dependencies.resolve-asset.token */
const TOKEN = Config.all([
  Config.option(Config.NonEmptyString("GITHUB_TOKEN")),
  Config.option(Config.NonEmptyString("GH_TOKEN")),
]).pipe(Config.map(([github, gh]) => Option.orElse(github, () => gh)));

const listRelease = ({
  name,
  version,
}: Planned): Effect.Effect<readonly Asset[], string, HttpClient.HttpClient> =>
  Effect.gen(function* list() {
    const token = yield* TOKEN;
    const request = pipe(
      HttpClientRequest.get(`${API}/${name}/releases/tags/v${version}`),
      HttpClientRequest.acceptJson,
      HttpClientRequest.setHeader("user-agent", "vpa"),
    );
    const authorized = Option.match(token, {
      onNone: () => request,
      onSome: (value) => HttpClientRequest.bearerToken(request, value),
    });
    const body = yield* fetchBytes(authorized);
    const text = new TextDecoder().decode(body);
    const { assets } = yield* Schema.decodeEffect(ReleaseSchema)(text);
    return assets;
  }).pipe(
    Effect.mapError(
      (cause) => `listing the assets of ${name} v${version} failed: ${reasonOf(cause)}`,
    ),
  );

const digestOf = ({ digest }: Asset): Option.Option<string> =>
  pipe(
    Option.fromNullishOr(digest),
    Option.filter((text) => SHA256_DIGEST.test(text)),
    Option.map(Str.replace(SHA256_DIGEST, "")),
  );

const namesOf = (assets: readonly Asset[]): readonly string[] =>
  pipe(
    assets,
    Arr.map(({ name }) => name),
  );

const listedPins = (planned: Planned, assets: readonly Asset[]): Lock => {
  const files = namesOf(assets);
  const picked = pipe(
    [planned.platform, ...PLATFORMS],
    Arr.map((platform) => pickFor(planned, platform, files)),
    Arr.getSomes,
  );
  return pipe(
    assets,
    Arr.filter(({ name }) => Arr.contains(picked, name)),
    Arr.map((asset) => [urlOf(planned, asset.name), digestOf(asset)] as const),
    Rec.fromEntries,
    Rec.getSomes,
  );
};

const pickListed =
  (planned: Planned) =>
  (assets: readonly Asset[]): Effect.Effect<Resolved, VpaError> =>
    pipe(
      pickFor(planned, planned.platform, namesOf(assets)),
      Option.match({
        onNone: () =>
          Effect.fail(
            checksFailed(
              `no asset of ${planned.name} v${planned.version} fits ${planned.platform}; list it in "assets" in vite.config.ts`,
            ),
          ),
        onSome: (file) =>
          Effect.succeed({ url: urlOf(planned, file), listed: listedPins(planned, assets) }),
      }),
    );

const listedUrl = (planned: Planned): Effect.Effect<string, VpaError, HttpClient.HttpClient> =>
  listRelease(planned).pipe(
    Effect.mapError((reason) =>
      checksFailed(
        `${reason}; write "assets" beside "sha256" in vite.config.ts, and the install lists no release`,
      ),
    ),
    Effect.flatMap(pickListed(planned)),
    Effect.map(({ url }) => url),
  );

/** @internal */
export const urlWithoutLock = (
  planned: Planned,
): Effect.Effect<string, VpaError, HttpClient.HttpClient> =>
  Option.match(planned.url, { onNone: () => listedUrl(planned), onSome: Effect.succeed });

const pickLike = (planned: Planned, lock: Lock): Option.Option<string> =>
  pipe(
    Rec.toEntries(lockedFiles(planned, lock)),
    Arr.sortBy(Order.mapInput(newestFirst, ([version]) => version)),
    Arr.findFirst(([version, files]) => {
      const renamed = pipe(files, Arr.map(Str.replaceAll(version, planned.version)));
      return pickFor(planned, planned.platform, renamed);
    }),
  );

const followOtherVersion =
  (planned: Planned, lock: Lock) =>
  (reason: string): Effect.Effect<Resolved, VpaError> =>
    pipe(
      pickLike(planned, lock),
      Option.match({
        onNone: () =>
          Effect.fail(
            checksFailed(
              `${reason}, and vpa-lock.json has no asset of another version to follow; list the asset in "assets" in vite.config.ts`,
            ),
          ),
        onSome: (file) => Effect.succeed({ url: urlOf(planned, file), listed: {} }),
      }),
    );

/** @internal */
export const releasedAsset = (
  planned: Planned,
  lock: Lock,
): Effect.Effect<Resolved, VpaError, HttpClient.HttpClient> =>
  listRelease(planned).pipe(
    Effect.matchEffect({
      onFailure: followOtherVersion(planned, lock),
      onSuccess: pickListed(planned),
    }),
  );
