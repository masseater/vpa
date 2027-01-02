import { isInside, segments, toPosix } from "@r_masseater/quinvaro";
import { checksFailed } from "@r_masseater/vpa";
import { Array as Arr, Effect, FileSystem, Path, pipe } from "effect";
import type { PlatformError } from "effect";

import { FILES, writeIndex } from "./cached.ts";
import type { FileServices } from "./cached.ts";
import { downloadEntries } from "./download.ts";
import type { DownloadServices, Pin } from "./download.ts";
import { skillFilesIn } from "./skill-files.ts";
import type { KeptFile } from "./skill-files.ts";
import { skillFolderOf } from "./skill-frontmatter.ts";

/**
 * @hime5 vpa-skills.fill.fill-error
 * @internal
 */
export type FillError = PlatformError.PlatformError | ReturnType<typeof checksFailed>;

/** @hime5 vpa-skills.fill.concurrency */
const CONCURRENCY = 16;

/** @hime5 vpa-skills.fill.read-only-mode */
const READ_ONLY = 0o444;

/** @hime5 vpa-skills.fill.read-only-executable-mode */
const READ_ONLY_EXECUTABLE = 0o555;

/** @hime5 vpa-skills.fill.mode-base */
const MODE_BASE = 8;

/** @hime5 vpa-skills.fill.runnable-by-its-owner */
const RUNNABLE_BY_ITS_OWNER = /[1357][0-7]{2}$/u;

const modeOf = (mode: number): number => {
  if (RUNNABLE_BY_ITS_OWNER.test(mode.toString(MODE_BASE))) {
    return READ_ONLY_EXECUTABLE;
  }
  return READ_ONLY;
};

const writeInto = (
  repository: string,
  directory: string,
): ((request: KeptFile) => Effect.Effect<void, FillError, FileServices>) =>
  Effect.fn(function* write({
    path: name,
    bytes,
    mode,
  }: KeptFile): Effect.fn.Return<void, FillError, FileServices> {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const file = path.join(directory, ...segments(name));
    if (!isInside(toPosix(directory))(toPosix(file))) {
      return yield* checksFailed(
        `the archive of ${repository} holds ${name}, which leads outside of it`,
      );
    }
    yield* fs.makeDirectory(path.dirname(file), { recursive: true });
    return yield* fs.writeFile(file, bytes, { mode: modeOf(mode) });
  });

/** @internal */
export const fillFrom = (
  pin: Pin,
): ((into: string) => Effect.Effect<void, FillError, DownloadServices>) =>
  Effect.fn(function* fill(into: string): Effect.fn.Return<void, FillError, DownloadServices> {
    const path = yield* Path.Path;
    const entries = yield* downloadEntries(pin);
    const { skillFiles, files } = skillFilesIn(entries);
    yield* Effect.forEach(files, writeInto(pin.repository, path.join(into, FILES)), {
      concurrency: CONCURRENCY,
      discard: true,
    });
    yield* writeIndex(into)(pipe(skillFiles, Arr.map(skillFolderOf)));
  });
