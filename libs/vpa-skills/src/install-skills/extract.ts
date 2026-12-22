import { toJson } from "@r_masseater/node-repo/text";
import { below, isInside } from "@r_masseater/quinvaro";
import type { checksFailed } from "@r_masseater/vpa";
import { placeAtomically } from "@r_masseater/vpa/download";
import type { readTarGz } from "@r_masseater/vpa/download";
import { Array as Arr, Effect, FileSystem, Option, Path, String as Str, pipe } from "effect";
import type { PlatformError } from "effect";

import { SEPARATOR } from "./archive.ts";
import type { FoundSkill } from "./archive.ts";

type VpaError = ReturnType<typeof checksFailed>;

type TarEntry = Effect.Success<ReturnType<typeof readTarGz>>[number];

/**
 * @hime5 vpa-skills.extract.file-services
 * @internal
 */
export type FileServices = FileSystem.FileSystem | Path.Path;

/**
 * @hime5 vpa-skills.extract.extract-error
 * @internal
 */
export type ExtractError = VpaError | PlatformError.PlatformError;

/**
 * @hime5 vpa-skills.extract.index-file
 * @internal
 */
export const INDEX = ".index.json";

/** @hime5 vpa-skills.extract.read-only-mode */
const READ_ONLY = 0o444;

/** @hime5 vpa-skills.extract.read-only-executable-mode */
const READ_ONLY_EXECUTABLE = 0o555;

/** @hime5 vpa-skills.extract.owner-execute-bit */
const OWNER_EXECUTE = 0o100;

/** @hime5 vpa-skills.extract.bit-base */
const BIT = 2;

/** @hime5 vpa-skills.extract.bit-set */
const SET = 1;

const modeOf = (mode: number): number => {
  if (Math.trunc(mode / OWNER_EXECUTE) % BIT === SET) {
    return READ_ONLY_EXECUTABLE;
  }
  return READ_ONLY;
};

const writeEntry =
  (staging: string, skill: FoundSkill) =>
  ({ header, bytes }: TarEntry): Effect.Effect<void, PlatformError.PlatformError, FileServices> =>
    Effect.gen(function* writeFile() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const relative = Option.getOrElse(below(skill.directory)(header.path), () => header.path);
      const file = path.join(staging, ...Str.split(SEPARATOR)(relative));
      yield* fs.makeDirectory(path.dirname(file), { recursive: true });
      yield* fs.writeFile(file, bytes);
      yield* fs.chmod(file, modeOf(header.mode));
    });

/**
 * @hime5 vpa-skills.extract.placement
 * @internal
 */
export interface Placement {
  readonly skill: FoundSkill;
  readonly target: string;
}

/** @internal */
export const extractSkill =
  ({ skill, target }: Placement) =>
  (entries: readonly TarEntry[]): Effect.Effect<void, ExtractError, FileServices> =>
    placeAtomically(target, (staging) =>
      Effect.forEach(
        pipe(
          entries,
          Arr.filter(
            ({ header }) => header.type === "File" && isInside(skill.directory)(header.path),
          ),
        ),
        writeEntry(staging, skill),
        { concurrency: 1, discard: true },
      ),
    );

/** @internal */
export const writeIndex =
  (directory: string) =>
  (available: readonly string[]): Effect.Effect<void, ExtractError, FileServices> =>
    Effect.gen(function* writeIndexFile() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      yield* fs.makeDirectory(directory, { recursive: true });
      const staging = yield* fs.makeTempDirectory({ directory, prefix: ".partial-" });
      const partial = path.join(staging, INDEX);
      yield* fs.writeFileString(partial, toJson(available));
      yield* fs.rename(partial, path.join(directory, INDEX));
      yield* fs.remove(staging, { recursive: true });
    });
