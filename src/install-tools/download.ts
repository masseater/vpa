import { sha256Of } from "@r_masseater/quinvaro/encoding";
import { Effect, Option } from "effect";
import { HttpClientRequest } from "effect/http";
import type { HttpClient } from "effect/http";

import { checksFailed, toolFailed } from "#/errors.ts";
import type { VpToolsError } from "#/errors.ts";
import { fetchBytes } from "#/http.ts";

import type { Planned } from "./plan.ts";

/**
 * @hime5 vite-plus-adopt.download.downloaded
 * @internal
 */
export interface Downloaded {
  readonly bytes: Uint8Array;
  readonly sha256: string;
}

const verified =
  (url: string, expected: Option.Option<string>) =>
  (downloaded: Downloaded): Effect.Effect<Downloaded, VpToolsError> =>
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
  ): Effect.Effect<Downloaded, VpToolsError, HttpClient.HttpClient> =>
    fetchBytes(HttpClientRequest.get(url)).pipe(
      Effect.mapError(toolFailed(`downloading ${name}@${version}`)),
      Effect.flatMap((bytes) =>
        sha256Of(bytes).pipe(Effect.map((sha256): Downloaded => ({ bytes, sha256 }))),
      ),
      Effect.flatMap(verified(url, expected)),
    );
