import { Effect, Option, Schedule, pipe } from "effect";
import { HttpClient } from "effect/http";
import type { HttpClientRequest, HttpClientError } from "effect/http";

/**
 * First wait before retrying a failed download, doubled on each retry.
 * @hime5 vite-plus-adopt.http.retry-delay
 */
const RETRY_DELAY = "1 second";

/**
 * Most times a failed download is tried again.
 * @hime5 vite-plus-adopt.http.retries
 */
const RETRIES = 4;

/**
 * Status a release host answers with when the signed download URL it redirected to has expired.
 * @hime5 vite-plus-adopt.http.expired-signed-url
 */
const EXPIRED_SIGNED_URL = 618;

/** Tells whether a download failed because its signed URL expired, which asking again fixes. */
const signedUrlExpired = (error: HttpClientError.HttpClientError): boolean =>
  pipe(
    Option.fromUndefinedOr(error.response),
    Option.exists(({ status }) => status === EXPIRED_SIGNED_URL),
  );

/**
 * Downloads a file into memory, retrying transient failures and expired signed URLs with backoff.
 * @internal
 */
export const fetchBytes = (
  request: HttpClientRequest.HttpClientRequest,
): Effect.Effect<Uint8Array, HttpClientError.HttpClientError, HttpClient.HttpClient> =>
  Effect.gen(function* fetchArchive() {
    const httpClient = yield* HttpClient.HttpClient;
    const response = yield* httpClient
      .pipe(
        HttpClient.filterStatusOk,
        HttpClient.retryTransient({
          schedule: Schedule.exponential(RETRY_DELAY),
          times: RETRIES,
          while: signedUrlExpired,
        }),
      )
      .execute(request);
    const body = yield* response.arrayBuffer;
    return new Uint8Array(body);
  });
