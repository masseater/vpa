import { SKILL_FILE } from "@r_masseater/glossary";
import { join, segments } from "@r_masseater/quinvaro";
import { checksFailed } from "@r_masseater/vpa";
import { Array as Arr, Effect, FileSystem, Option, Path, Schema, pipe } from "effect";
import type { PlatformError } from "effect";

import { SkillName } from "#/settings.ts";

import { selectSkills } from "./select.ts";
import type { FoundSkill, SkillFolder, Wanted } from "./select.ts";

type VpaError = ReturnType<typeof checksFailed>;

/**
 * @hime5 vpa-skills.cached.file-services
 * @internal
 */
export type FileServices = FileSystem.FileSystem | Path.Path;

/**
 * @hime5 vpa-skills.cached.cached
 * @internal
 */
export interface Cached {
  readonly skills: readonly FoundSkill[];
  readonly broken: readonly string[];
}

/** @hime5 vpa-skills.cached.index-file */
const INDEX_FILE = "index.json";

/**
 * @hime5 vpa-skills.cached.files
 * @internal
 */
export const FILES = "files";

/** @hime5 vpa-skills.cached.whole-commit */
const WHOLE_COMMIT: Cached = { skills: [], broken: [""] };

/** @hime5 vpa-skills.cached.no-bytes */
const NO_BYTES = 0;

/** @hime5 vpa-skills.cached.index */
const Index = Schema.Struct({
  directory: Schema.String,
  name: Schema.OptionFromOptionalKey(Schema.String),
}).pipe(Schema.Array, Schema.fromJsonString);

const isSkillName = Schema.is(SkillName);

/** @internal */
export const writeIndex = (
  entry: string,
): ((
  folders: readonly SkillFolder[],
) => Effect.Effect<void, PlatformError.PlatformError, FileServices>) =>
  Effect.fn(function* write(
    folders: readonly SkillFolder[],
  ): Effect.fn.Return<void, PlatformError.PlatformError, FileServices> {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const text = yield* Schema.encodeEffect(Index)(folders).pipe(Effect.orDie);
    yield* fs.writeFileString(path.join(entry, INDEX_FILE), text);
  });

const readIndex = Effect.fn(
  function* readIndex(entry: string) {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const text = yield* fs.readFileString(path.join(entry, INDEX_FILE));
    const folders = yield* Schema.decodeEffect(Index)(text);
    return pipe(
      folders,
      Arr.map(({ directory, name }) => ({
        directory,
        name: name.pipe(Option.filter(isSkillName)),
      })),
    );
  },
  Effect.tapError(Effect.logDebug),
  Effect.option,
);

/** @internal */
export const placeOf = (
  entry: string,
  { directory }: FoundSkill,
): Effect.Effect<string, never, Path.Path> =>
  Path.Path.pipe(Effect.map((path) => path.join(entry, FILES, ...segments(directory))));

const lacksSkillFile = (
  entry: string,
): ((skill: FoundSkill) => Effect.Effect<boolean, never, FileServices>) =>
  Effect.fn(
    function* lacks(skill: FoundSkill) {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const place = yield* placeOf(entry, skill);
      const { size } = yield* fs.stat(path.join(place, SKILL_FILE));
      return Number(size) === NO_BYTES;
    },
    Effect.tapError(Effect.logDebug),
    Effect.orElseSucceed(() => true),
  );

/** @internal */
export const readCached = (
  wanted: Wanted,
): ((entry: string) => Effect.Effect<Cached, VpaError, FileServices>) =>
  Effect.fn(function* read(entry: string): Effect.fn.Return<Cached, VpaError, FileServices> {
    const index = yield* readIndex(entry);
    if (Option.isNone(index)) {
      return WHOLE_COMMIT;
    }
    const skills = yield* Effect.fromResult(selectSkills(wanted)(index.value)).pipe(
      Effect.mapError(checksFailed),
    );
    const broken = yield* Effect.filter(skills, lacksSkillFile(entry), {
      concurrency: "unbounded",
    });
    return {
      skills,
      broken: pipe(
        broken,
        Arr.map(({ directory }) => join(FILES)(directory)),
      ),
    };
  });
