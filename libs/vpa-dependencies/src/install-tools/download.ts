import { sha256Of } from "@r_masseater/quinvaro";
import { checksFailed, toolFailed } from "@r_masseater/vpa";
import { fetchBytes } from "@r_masseater/vpa/download";
import { Effect, Option } from "effect";
import { HttpClientRequest } from "effect/http";
import type { HttpClient } from "effect/http";

import { LOCK_FILE } from "./lock.ts";
import type { Planned } from "./plan.ts";

type VpaError = ReturnType<typeof checksFailed>;

/** @hime5 vpa-dependencies.download.download */
type Download = Effect.Effect<Uint8Array, VpaError, HttpClient.HttpClient>;

/**
 * @hime5 vpa-dependencies.download.pin
 * @internal
 */
export interface Pin {
  readonly sha256: string;
  readonly origin: string;
}

/**
 * @hime5 vpa-dependencies.download.archive
 * @internal
 */
export interface Archive {
  readonly sha256: string;
  readonly bytes: Download;
}

const fetched = ({ name, version }: Planned, url: string): Download =>
  fetchBytes(HttpClientRequest.get(url)).pipe(
    Effect.mapError(toolFailed(`downloading ${name}@${version}`)),
  );

const verified =
  (url: string, { sha256, origin }: Pin) =>
  (bytes: Uint8Array): Effect.Effect<Uint8Array, VpaError> =>
    sha256Of(bytes).pipe(
      Effect.filterOrFail(
        (found) => found === sha256,
        (found) => checksFailed(`${url} has sha256 ${found}, but ${origin} pins ${sha256}`),
      ),
      Effect.as(bytes),
    );

/** @internal */
export const checkedDownload = (planned: Planned, url: string, pin: Pin): Download =>
  fetched(planned, url).pipe(Effect.flatMap(verified(url, pin)));

/** @internal */
export const archiveOf = (
  planned: Planned,
  url: string,
  pinned: Option.Option<string>,
): Effect.Effect<Archive, VpaError, HttpClient.HttpClient> =>
  Option.match(pinned, {
    onNone: () =>
      Effect.gen(function* fetchFirst() {
        const bytes = yield* fetched(planned, url);
        const sha256 = yield* sha256Of(bytes);
        return { sha256, bytes: Effect.succeed(bytes) };
      }),
    onSome: (sha256) =>
      Effect.succeed({
        sha256,
        bytes: checkedDownload(planned, url, { sha256, origin: LOCK_FILE }),
      }),
  });
