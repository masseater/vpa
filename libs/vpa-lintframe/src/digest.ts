import { Array as Arr, Effect } from "effect";
import { Hex } from "effect/encoding";

/** @hime5 vpa-lintframe.digest.separator */
const SEPARATOR = "\0";

/** @internal */
export const sha256 = (bytes: Uint8Array<ArrayBuffer>): Effect.Effect<string> =>
  Effect.promise(() => crypto.subtle.digest("SHA-256", bytes)).pipe(
    Effect.map((buffer) => Hex.encode(new Uint8Array(buffer))),
  );

/** @internal */
export const digestOf = (parts: readonly string[]): Effect.Effect<string> =>
  sha256(new TextEncoder().encode(Arr.join(parts, SEPARATOR)));
