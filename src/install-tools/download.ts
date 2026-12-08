import { Array as Arr, Effect, Option, String as Str, pipe } from "effect";
import { HttpClientRequest } from "effect/http";
import type { HttpClient } from "effect/http";

import { attempt } from "#/attempt.ts";
import { checksFailed, toolFailed } from "#/errors.ts";
import type { VpToolsError } from "#/errors.ts";
import { fetchBytes } from "#/http.ts";

import type { Planned } from "./plan.ts";

/**
 * Radix of the digits a checksum is written in.
 * @hime5 vite-plus-adopt.download.hex
 */
const HEX = 16;

/**
 * Number of hex digits each checksum byte is padded to.
 * @hime5 vite-plus-adopt.download.byte-digits
 */
const BYTE_DIGITS = 2;

/** Writes a digest as a lowercase hex string. */
const hexOf = (digest: ArrayBuffer): string =>
  pipe(
    [...new Uint8Array(digest)],
    Arr.map((byte) => Str.padStart(BYTE_DIGITS, "0")(byte.toString(HEX))),
    Arr.join(""),
  );

/** Computes the SHA-256 checksum of downloaded bytes as hex. */
const sha256Of = (bytes: Uint8Array): Effect.Effect<string, VpToolsError> =>
  attempt("sha256")(() => crypto.subtle.digest("SHA-256", new Uint8Array(bytes))).pipe(
    Effect.map(hexOf),
  );

/**
 * Bytes of a downloaded tool archive with their computed checksum.
 * @internal
 */
export interface Downloaded {
  readonly bytes: Uint8Array;
  readonly sha256: string;
}

/**
 * Checks a download against the checksum pinned in vpa-lock.json and fails on a mismatch, passing
 * it through when nothing is pinned.
 */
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

/**
 * Downloads a tool release asset, computes its checksum and verifies it against the pinned one.
 * @internal
 */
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
