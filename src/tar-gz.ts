import { Effect, Stream } from "effect";
import { Tar } from "effect/encoding";

import { attempt } from "./attempt.ts";
import { toolFailed } from "./errors.ts";
import type { VpToolsError } from "./errors.ts";

/**
 * One entry of a downloaded archive: its tar header and its contents.
 * @internal
 */
export interface TarEntry {
  readonly header: Tar.Header;
  readonly bytes: Uint8Array;
}

/** Decompresses gzip bytes with the platform's decompression stream. */
const gunzipped = (data: Uint8Array): Effect.Effect<ArrayBuffer, VpToolsError> => {
  const compressed = new Blob([new Uint8Array(data)]).stream();
  return attempt("gunzip")(() =>
    new Response(compressed.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer(),
  );
};

/** Splits a decompressed tar archive into its entries with their contents read into memory. */
const untarred = (archive: ArrayBuffer): Effect.Effect<readonly TarEntry[], VpToolsError> =>
  Stream.make(new Uint8Array(archive)).pipe(
    Stream.pipeThroughChannel(Tar.decode()),
    Stream.mapEffect(({ header, body }) =>
      body.pipe(
        Stream.mkUint8Array,
        Effect.map((bytes): TarEntry => ({ header, bytes })),
      ),
    ),
    Stream.runCollect,
    Effect.mapError(toolFailed("untar")),
  );

/**
 * Unpacks a downloaded .tar.gz into its entries, reporting a failed step as a tool error.
 * @internal
 */
export const readTarGz = (data: Uint8Array): Effect.Effect<readonly TarEntry[], VpToolsError> =>
  Effect.flatMap(gunzipped(data), untarred);
