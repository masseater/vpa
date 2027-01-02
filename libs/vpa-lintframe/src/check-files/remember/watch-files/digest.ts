import { Effect, FileSystem } from "effect";
import type { Path, PlatformError } from "effect";
import { Digest } from "effect/crypto";

/**
 * @hime5 vpa-lintframe.digest.files
 * @internal
 */
export type FileServices = Digest.Digest | FileSystem.FileSystem | Path.Path;

const digestOfBytes = (bytes: Uint8Array): Effect.Effect<string, never, Digest.Digest> =>
  Digest.Digest.use((service) => service.digestHex(Digest.sha256, bytes));

/** @internal */
export const digestOf = (text: string): Effect.Effect<string, never, Digest.Digest> =>
  digestOfBytes(new TextEncoder().encode(text));

/** @internal */
export const digestOfFile = (
  file: string,
): Effect.Effect<string, PlatformError.PlatformError, Digest.Digest | FileSystem.FileSystem> =>
  FileSystem.FileSystem.pipe(
    Effect.flatMap((fs) => fs.readFile(file)),
    Effect.flatMap(digestOfBytes),
  );
