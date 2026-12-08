import { toJson } from "@r_masseater/node-repo/text";
import { isInside, below } from "@r_masseater/path-kit";
import { Array as Arr, Effect, FileSystem, Option, Path, String as Str, pipe } from "effect";
import type { PlatformError } from "effect";

import type { VpToolsError } from "#/errors.ts";
import { placeAtomically } from "#/place.ts";
import type { TarEntry } from "#/tar-gz.ts";

import { SEPARATOR } from "./archive.ts";
import type { FoundSkill } from "./archive.ts";

/**
 * Platform services that unpacking a skill onto disk requires.
 * @internal
 */
export type FileServices = FileSystem.FileSystem | Path.Path;

/**
 * Ways unpacking a skill or writing the skill index can fail, from the tool itself or the file
 * system.
 * @internal
 */
export type ExtractError = VpToolsError | PlatformError.PlatformError;

/**
 * File name of the list of available skills kept in the skills directory.
 * @internal
 * @hime5 vite-plus-adopt.extract.index-file
 */
export const INDEX = ".index.json";

/**
 * Permission bits given to an unpacked skill file that is not executable, so nobody edits installed
 * skills by hand.
 * @hime5 vite-plus-adopt.extract.read-only-mode
 */
const READ_ONLY = 0o444;

/**
 * Permission bits given to an unpacked skill file whose archive entry was executable by its owner.
 * @hime5 vite-plus-adopt.extract.read-only-executable-mode
 */
const READ_ONLY_EXECUTABLE = 0o555;

/**
 * Octal place of the owner's execute bit in a tar entry's mode.
 * @hime5 vite-plus-adopt.extract.owner-execute-bit
 */
const OWNER_EXECUTE = 0o100;

/**
 * Base of one permission bit, used to isolate the owner's execute bit.
 * @hime5 vite-plus-adopt.extract.bit-base
 */
const BIT = 2;

/**
 * Value of the isolated execute bit when the owner may run the file.
 * @hime5 vite-plus-adopt.extract.bit-set
 */
const SET = 1;

/**
 * Picks read-only permissions for an unpacked file, keeping it executable when the archive marked
 * it so for its owner.
 */
const modeOf = (mode: number): number => {
  if (Math.trunc(mode / OWNER_EXECUTE) % BIT === SET) {
    return READ_ONLY_EXECUTABLE;
  }
  return READ_ONLY;
};

/**
 * Writes one archive file of a skill into the staging directory at its path below the skill's
 * directory, with read-only permissions.
 */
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
 * A skill found in an archive and the directory it is installed into.
 * @internal
 */
export interface Placement {
  readonly skill: FoundSkill;
  readonly target: string;
}

/**
 * Installs one skill's files from the archive entries into its target directory atomically,
 * ignoring entries outside the skill.
 * @internal
 */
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

/**
 * Records the names of the available skills in the skills directory, replacing the previous list in
 * one rename.
 * @internal
 */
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
