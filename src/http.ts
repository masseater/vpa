import { Effect, Option, Schedule, pipe } from "effect";
import { HttpClient } from "effect/http";
import type { HttpClientRequest, HttpClientError } from "effect/http";

/** @hime5 vite-plus-adopt.http.retry-delay First wait before retrying a failed download, doubled on each retry. */
const RETRY_DELAY = "1 second";

/** @hime5 vite-plus-adopt.http.retries Most times a failed download is tried again. */
const RETRIES = 4;

/** @hime5 vite-plus-adopt.http.expired-signed-url Status a release host answers with when the signed download URL it redirected to has expired. */
const EXPIRED_SIGNED_URL = 618;

const signedUrlExpired = (error: HttpClientError.HttpClientError): boolean =>
  pipe(
    Option.fromUndefinedOr(error.response),
    Option.exists(({ status }) => status === EXPIRED_SIGNED_URL),
  );

/** @internal */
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
