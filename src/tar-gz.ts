import { gunzip } from "@r_masseater/quinvaro/encoding";
import { Effect, Stream } from "effect";
import { Tar } from "effect/encoding";

import { toolFailed } from "./errors.ts";
import type { VpToolsError } from "./errors.ts";

/**
 * @hime5 vite-plus-adopt.tar-gz.tar-entry
 * @internal
 */
export interface TarEntry {
  readonly header: Tar.Header;
  readonly bytes: Uint8Array;
}

const gunzipped = (data: Uint8Array): Effect.Effect<Uint8Array, VpToolsError> =>
  gunzip(data).pipe(Effect.mapError(toolFailed("gunzip")));

const untarred = (archive: Uint8Array): Effect.Effect<readonly TarEntry[], VpToolsError> =>
  Stream.make(archive).pipe(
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

/** @internal */
export const readTarGz = (data: Uint8Array): Effect.Effect<readonly TarEntry[], VpToolsError> =>
  Effect.flatMap(gunzipped(data), untarred);
