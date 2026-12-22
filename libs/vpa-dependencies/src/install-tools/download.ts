import { sha256Of } from "@r_masseater/quinvaro";
import { checksFailed, toolFailed } from "@r_masseater/vpa";
import { fetchBytes } from "@r_masseater/vpa/download";
import { Effect, Option } from "effect";
import { HttpClientRequest } from "effect/http";
import type { HttpClient } from "effect/http";

import type { Planned } from "./plan.ts";

type VpaError = ReturnType<typeof checksFailed>;

/**
 * @hime5 vpa-dependencies.download.downloaded
 * @internal
 */
export interface Downloaded {
  readonly bytes: Uint8Array;
  readonly sha256: string;
}

const verified =
  (url: string, expected: Option.Option<string>) =>
  (downloaded: Downloaded): Effect.Effect<Downloaded, VpaError> =>
    Option.match(expected, {
      onNone: () => Effect.succeed(downloaded),
      onSome: (pinned) =>
        Effect.filterOrFail(
          Effect.succeed(downloaded),
          ({ sha256 }) => sha256 === pinned,
          ({ sha256 }) =>
            checksFailed(`${url} has sha256 ${sha256}, but vpa-lock.json pins ${pinned}`),
        ),
    });

/** @internal */
export const downloadAsset =
  (expected: Option.Option<string>) =>
  (
    { name, version }: Planned,
    url: string,
  ): Effect.Effect<Downloaded, VpaError, HttpClient.HttpClient> =>
    fetchBytes(HttpClientRequest.get(url)).pipe(
      Effect.mapError(toolFailed(`downloading ${name}@${version}`)),
      Effect.flatMap((bytes) =>
        sha256Of(bytes).pipe(Effect.map((sha256): Downloaded => ({ bytes, sha256 }))),
      ),
      Effect.flatMap(verified(url, expected)),
    );
