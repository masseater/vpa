import { Effect, FileSystem } from "effect";
import type { PlatformError } from "effect";
import { Hex } from "effect/encoding";

const sha256 = (bytes: Uint8Array): Effect.Effect<string> =>
  Effect.promise(() => crypto.subtle.digest("SHA-256", new Uint8Array(bytes))).pipe(
    Effect.map((buffer) => Hex.encode(new Uint8Array(buffer))),
  );

/** @internal */
export const digestOf = (text: string): Effect.Effect<string> =>
  sha256(new TextEncoder().encode(text));

/** @internal */
export const digestOfFile = (
  file: string,
): Effect.Effect<string, PlatformError.PlatformError, FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readFile(file)),
    Effect.flatMap(sha256),
  );
