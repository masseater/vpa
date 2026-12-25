import { describe, it } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, Fiber, Ref, Stream } from "effect";
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http";
import { TestClock } from "effect/testing";

import { fetchBytes } from "./http.ts";

/** @hime5 vpa.test.http.steps */
const STEPS = 60;

/** @hime5 vpa.test.http.missing */
const MISSING = 404;

/** @hime5 vpa.test.http.too-many-requests */
const TOO_MANY_REQUESTS = 429;

/** @hime5 vpa.test.http.whole */
const WHOLE = "the whole archive";

/** @hime5 vpa.test.http.parts */
const PARTS = Stream.make("the ", "whole ", "archive").pipe(
  Stream.map((part) => new TextEncoder().encode(part)),
);

/** @hime5 vpa.test.http.closed */
const CLOSED = Stream.fail(new Error("the connection closed"));

const answer = (body: Stream.Stream<Uint8Array<ArrayBuffer>, Error>): Effect.Effect<Response> =>
  Effect.map(Stream.toReadableStreamEffect(body), (stream) => new Response(stream));

const refused = (seconds: string): Effect.Effect<Response> =>
  Effect.sync(
    () => new Response("", { status: TOO_MANY_REQUESTS, headers: { "retry-after": seconds } }),
  );

/** @hime5 vpa.test.http.answers */
const ANSWERS = {
  cut: PARTS.pipe(Stream.concat(CLOSED), answer),
  empty: answer(Stream.empty),
  limited: refused("20"),
  "limited-for-an-hour": refused("3600"),
  missing: Effect.sync(() => new Response("no such file", { status: MISSING })),
  silent: Effect.never,
  slow: PARTS.pipe(
    Stream.tap(() => Effect.sleep("20 seconds")),
    answer,
  ),
  stuck: PARTS.pipe(Stream.concat(Stream.never), answer),
  whole: answer(PARTS),
};

type AnswerName = keyof typeof ANSWERS;

/** @hime5 vpa.test.http.fetched */
interface Fetched {
  readonly asked: readonly AnswerName[];
  readonly outcome: string;
}

/** @hime5 vpa.test.http.pause */
const pause = TestClock.withLive(Effect.sleep("1 millis"));

/** @hime5 vpa.test.http.passing-time */
const passingTime = TestClock.adjust("5 seconds").pipe(
  Effect.andThen(pause),
  Effect.repeat({ times: STEPS }),
);

const fetched = (...answers: readonly AnswerName[]): Effect.Effect<Fetched> =>
  Effect.gen(function* fetchAnswers() {
    const names = yield* Ref.make<readonly AnswerName[]>([]);
    const client = HttpClient.make((request) =>
      Ref.modify(names, (before) => {
        const name = answers[before.length] ?? "missing";
        return [ANSWERS[name], Arr.append(before, name)];
      }).pipe(
        Effect.flatten,
        Effect.map((response) => HttpClientResponse.fromWeb(request, response)),
      ),
    );
    const fiber = yield* HttpClientRequest.get("https://example.com/archive").pipe(
      fetchBytes,
      Effect.provideService(HttpClient.HttpClient, client),
      Effect.match({
        onFailure: ({ message }) => message,
        onSuccess: (bytes) => new TextDecoder().decode(bytes),
      }),
      Effect.forkChild,
    );
    yield* passingTime;
    const outcome = yield* Fiber.join(fiber);
    const asked = yield* Ref.get(names);
    return { asked, outcome };
  });

describe("fetchBytes", () => {
  it.effect("asks again when the connection closes in the middle of the body", () =>
    Effect.gen(function* cutOnce() {
      const got = yield* fetched("cut", "whole");
      deepStrictEqual(got, { asked: ["cut", "whole"], outcome: WHOLE });
    }),
  );

  it.effect("asks again when no headers come, or no more of the body", () =>
    Effect.gen(function* silentTwice() {
      const got = yield* fetched("silent", "stuck", "whole");
      deepStrictEqual(got, { asked: ["silent", "stuck", "whole"], outcome: WHOLE });
    }),
  );

  it.effect("lets a slow body finish as long as it keeps moving", () =>
    Effect.gen(function* slow() {
      const got = yield* fetched("slow", "whole");
      deepStrictEqual(got, { asked: ["slow"], outcome: WHOLE });
    }),
  );
});

describe("fetchBytes, when no try helps", () => {
  it.effect("waits as long as the server asks for, but not for more than a minute", () =>
    Effect.gen(function* limited() {
      const soon = yield* fetched("limited", "whole");
      const later = yield* fetched("limited-for-an-hour", "whole");
      deepStrictEqual(
        [soon, later],
        [
          { asked: ["limited", "whole"], outcome: WHOLE },
          {
            asked: ["limited-for-an-hour"],
            outcome: "StatusCode: non 2xx status code (429 GET https://example.com/archive)",
          },
        ],
      );
    }),
  );

  it.effect("fails instead of giving a part of the body when every try is cut", () =>
    Effect.gen(function* alwaysCut() {
      const tries = ["cut", "cut", "cut", "cut", "cut"] as const;
      const got = yield* fetched(...tries, "whole");
      deepStrictEqual(got, {
        asked: tries,
        outcome: "Decode error (200 GET https://example.com/archive)",
      });
    }),
  );

  it.effect("asks once for a file that is missing and once for an empty one", () =>
    Effect.gen(function* answeredOnce() {
      const missing = yield* fetched("missing", "whole");
      const empty = yield* fetched("empty", "whole");
      deepStrictEqual(
        [missing, empty],
        [
          {
            asked: ["missing"],
            outcome: "StatusCode: non 2xx status code (404 GET https://example.com/archive)",
          },
          { asked: ["empty"], outcome: "" },
        ],
      );
    }),
  );
});
