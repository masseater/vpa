import { layerTest as serverLayer } from "@effect/platform-node/NodeHttpServer";
import { layer } from "@effect/vitest";
import { strictEqual } from "@effect/vitest/utils";
import { Array as Arr, Effect, Layer, Ref, String as Str, pipe } from "effect";
import { FetchHttpClient, HttpServer, HttpServerRequest, HttpServerResponse } from "effect/http";
import { Otlp, OtlpExporter } from "effect/observability";

import { callAddon } from "./load.ts";

/** @hime5 vpa-lintframe.test.trace-export.name */
const NAME = '"name":"many"';

/** @hime5 vpa-lintframe.test.trace-export.many */
const MANY = 10_000;

/** @hime5 vpa-lintframe.test.trace-export.spans */
const SPANS = pipe(
  Arr.makeBy(MANY, (id) => `{"id":${id},"parent":null,${NAME},"start":0,"end":1,"attributes":{}}`),
  Arr.join(","),
  (spans) => `[${spans}]`,
);

/** @hime5 vpa-lintframe.test.trace-export.exporter-layer */
const exporterLayer = Layer.unwrap(
  HttpServer.addressFormattedWith((baseUrl) =>
    Effect.succeed(Otlp.layerJson({ baseUrl, resource: { serviceName: "probe" } })),
  ),
).pipe(Layer.provide(FetchHttpClient.layer), Layer.provideMerge(serverLayer));

layer(exporterLayer, { excludeTestServices: true })("the exporter of a linter", (it) => {
  it.effect("receives every span of a call that has more than its queue holds", () =>
    Effect.gen(function* receives() {
      const received = yield* Ref.make("");
      yield* HttpServer.serveEffect(
        Effect.gen(function* receive() {
          const request = yield* HttpServerRequest.HttpServerRequest;
          const sent = yield* request.text;
          yield* Ref.update(received, Str.concat(sent));
          return HttpServerResponse.empty();
        }),
      );
      yield* callAddon({
        addon: Effect.succeed({ startSpans: () => MANY, takeSpans: () => SPANS }),
        name: "probe",
        files: MANY,
        call: () => "",
        failWith: () => (): string => "refused",
      });
      const { flush } = yield* OtlpExporter.Flusher;
      yield* flush;
      const texts = yield* Ref.get(received);
      const [, ...found] = Str.split(NAME)(texts);
      strictEqual(found.length, MANY);
    }),
  );
});
