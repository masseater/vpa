import { sha256Of } from "@r_masseater/quinvaro";
import { checksFailed, toolFailed } from "@r_masseater/vpa";
import { fetchBytes } from "@r_masseater/vpa/download";
import { Effect, Option } from "effect";
import { HttpClientRequest } from "effect/http";
import type { HttpClient } from "effect/http";

import type { Planned } from "./plan.ts";

type VpaError = ReturnType<typeof checksFailed>;

/** @hime5 vpa-dependencies.download.download */
type Download = Effect.Effect<Uint8Array, VpaError, HttpClient.HttpClient>;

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
  (url: string, pinned: string) =>
  (bytes: Uint8Array): Effect.Effect<Uint8Array, VpaError> =>
    sha256Of(bytes).pipe(
      Effect.filterOrFail(
        (sha256) => sha256 === pinned,
        (sha256) => checksFailed(`${url} has sha256 ${sha256}, but vpa-lock.json pins ${pinned}`),
      ),
      Effect.as(bytes),
    );

/** @internal */
export const archiveOf = (
  planned: Planned,
  url: string,
  pin: Option.Option<string>,
): Effect.Effect<Archive, VpaError, HttpClient.HttpClient> => {
  const download = fetched(planned, url);
  return Option.match(pin, {
    onNone: () =>
      Effect.gen(function* fetchFirst() {
        const bytes = yield* download;
        const sha256 = yield* sha256Of(bytes);
        return { sha256, bytes: Effect.succeed(bytes) };
      }),
    onSome: (sha256) => {
      const bytes = download.pipe(Effect.flatMap(verified(url, sha256)));
      return Effect.succeed({ sha256, bytes });
    },
  });
};
