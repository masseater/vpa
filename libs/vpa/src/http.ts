import { Duration, Effect, Option, Predicate, Result, Schedule, Stream, pipe } from "effect";
import { Headers, HttpClient, HttpClientError, HttpClientResponse } from "effect/http";
import type { HttpClientRequest } from "effect/http";

/** @hime5 vpa.http.retries */
const RETRIES = 4;

/** @hime5 vpa.http.retry-delay */
const RETRY_DELAY = "1 second";

/** @hime5 vpa.http.longest-wait */
const LONGEST_WAIT = Duration.fromInputUnsafe("1 minute");

/** @hime5 vpa.http.silence */
const SILENCE = "30 seconds";

/** @hime5 vpa.http.expired-signed-url */
const EXPIRED_SIGNED_URL = 618;

const signedUrlExpired = (error: HttpClientError.HttpClientError): boolean =>
  pipe(
    Option.fromUndefinedOr(error.response),
    Option.exists(({ status }) => status === EXPIRED_SIGNED_URL),
  );

const isWorthTheWait = ({
  input: { response },
  now,
}: Schedule.InputMetadata<HttpClientError.HttpClientError>): boolean =>
  !pipe(
    Option.fromUndefinedOr(response),
    Option.flatMap(({ headers }) => Headers.get(headers, "retry-after")),
    Option.map(Headers.parseRetryAfter),
    Option.flatMap(Result.getSuccess),
    Option.exists((asked) =>
      Duration.isGreaterThan(Headers.retryAfterDelay(asked, now), LONGEST_WAIT),
    ),
  );

/** @hime5 vpa.http.waits */
const waits = Schedule.exponential(RETRY_DELAY).pipe(Schedule.while(isWorthTheWait));

const bodyWasCut = ({ reason }: HttpClientError.HttpClientError): boolean =>
  Predicate.isTagged(reason, "DecodeError");

const wentSilent = ({
  request,
}: HttpClientResponse.HttpClientResponse): HttpClientError.HttpClientError =>
  new HttpClientError.HttpClientError({
    reason: new HttpClientError.TransportError({
      request,
      description: `no data for ${SILENCE}`,
    }),
  });

const withWholeBody = (
  response: HttpClientResponse.HttpClientResponse,
): Effect.Effect<HttpClientResponse.HttpClientResponse, HttpClientError.HttpClientError> =>
  response.stream.pipe(
    Stream.timeoutOrElse({
      duration: SILENCE,
      orElse: () => response.pipe(wentSilent, Stream.fail),
    }),
    Stream.mkUint8Array,
    Effect.map((bytes) => HttpClientResponse.fromWeb(response.request, new Response(bytes))),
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
        HttpClient.timeout(SILENCE),
        HttpClient.transformResponse(Effect.flatMap(withWholeBody)),
        HttpClient.retryTransient({
          retryOn: "errors-only",
          schedule: waits,
          times: RETRIES,
          while: Predicate.or(signedUrlExpired, bodyWasCut),
        }),
      )
      .execute(request);
    const body = yield* response.arrayBuffer;
    return new Uint8Array(body);
  });
