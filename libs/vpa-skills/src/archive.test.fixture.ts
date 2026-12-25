import { Effect, Stream } from "effect";
import { Tar } from "effect/encoding";

/** @hime5 vpa-skills.test.archive.top-directory */
const TOP = "skills-0123456";

/** @hime5 vpa-skills.test.archive.text-mode */
const TEXT = 0o644;

/** @internal */
export const file = (path: string, text: string, mode: number = TEXT): Tar.Entry =>
  Tar.file(`${TOP}/${path}`, text, { mode });

/** @internal */
export const symlink = (path: string, target: string): Tar.Entry =>
  Tar.symlink(`${TOP}/${path}`, target);

const zipped = (tar: Uint8Array<ArrayBuffer>): Promise<Uint8Array> => {
  const stream = new Blob([tar]).stream().pipeThrough(new CompressionStream("gzip"));
  return new Response(stream).bytes();
};

/** @internal */
export const answering = (entries: readonly Tar.Entry[]): Effect.Effect<() => Response> =>
  Stream.fromIterable(entries).pipe(
    Stream.pipeThroughChannel(Tar.encode()),
    Stream.mkUint8Array,
    Effect.orDie,
    Effect.flatMap((tar) => Effect.promise(() => zipped(tar))),
    Effect.map((archive) => (): Response => new Response(new Uint8Array(archive))),
  );
