import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Path,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { PlatformError } from "effect";
import type { HttpClient } from "effect/http";

import type { VpToolsError } from "#/errors.ts";
import type { TarEntry } from "#/tar-gz.ts";

import { SEPARATOR, downloadEntries, labelOf, skillsIn } from "./archive.ts";
import type { Declared, FoundSkill } from "./archive.ts";
import { INDEX, extractSkill, writeIndex } from "./extract.ts";
import { selectSkills } from "./select.ts";

/**
 * A skill source after resolution: its repository label, the chosen skill names and the folder
 * holding them.
 * @internal
 */
export interface Resolved {
  readonly repository: string;
  readonly names: readonly string[];
  readonly directory: string;
}

/**
 * Platform services needed to resolve a remote skill source: files, paths and HTTP.
 * @internal
 */
export type SourceServices = FileSystem.FileSystem | Path.Path | HttpClient.HttpClient;

/**
 * Failures that resolving a skill source can end with.
 * @internal
 */
export type SourceError = VpToolsError | PlatformError.PlatformError;

/** Schema of the cached index file, a JSON list of every skill name the archive offered. */
const Index = Schema.String.pipe(Schema.Array, Schema.fromJsonString);

/**
 * Reads the cached list of available skills for a commit, or nothing when it is missing or
 * unreadable.
 */
const readIndex = (
  directory: string,
): Effect.Effect<Option.Option<readonly string[]>, never, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* readIndexFile() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const text = yield* fs.readFileString(path.join(directory, INDEX));
    return yield* Schema.decodeEffect(Index)(text);
  }).pipe(Effect.option);

/** Tells whether a skill folder already exists in the cache. */
const isPresent =
  (directory: string) =>
  (name: string): Effect.Effect<boolean, never, FileSystem.FileSystem | Path.Path> =>
    Effect.gen(function* checkPresent() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      return yield* fs.exists(path.join(directory, name));
    }).pipe(Effect.orElseSucceed(() => false));

/** Lists the selected skills that the cache folder does not hold yet. */
const missingFrom = (
  directory: string,
  names: readonly string[],
): Effect.Effect<readonly string[], never, FileSystem.FileSystem | Path.Path> =>
  pipe(
    names,
    Effect.filter((name) => isPresent(directory)(name).pipe(Effect.map((present) => !present))),
  );

/**
 * Answers the selected skills from the cache alone, or nothing when the index or some skill is
 * missing.
 */
const cachedNames = (
  declared: Declared,
  directory: string,
): Effect.Effect<
  Option.Option<readonly string[]>,
  VpToolsError,
  FileSystem.FileSystem | Path.Path
> =>
  Effect.gen(function* fromCache() {
    const index = yield* readIndex(directory);
    if (Option.isNone(index)) {
      return Option.none();
    }
    const names = yield* selectSkills({ label: labelOf(declared), skills: declared.source.skills })(
      index.value,
    );
    const missing = yield* missingFrom(directory, names);
    return Option.liftPredicate(names, () => Arr.isReadonlyArrayEmpty(missing));
  });

/** Unpacks one skill from the downloaded archive unless the cache already holds it. */
const extractMissing =
  (entries: readonly TarEntry[], directory: string) =>
  (skill: FoundSkill): Effect.Effect<void, SourceError, FileSystem.FileSystem | Path.Path> =>
    Effect.gen(function* extractIfMissing() {
      const path = yield* Path.Path;
      const present = yield* isPresent(directory)(skill.name);
      if (!present) {
        yield* extractSkill({ skill, target: path.join(directory, skill.name) })(entries);
      }
    });

/**
 * Downloads the repository archive, extracts the selected skills into the cache and records the
 * index of all skills found.
 */
const fetchNames = (
  declared: Declared,
  directory: string,
): Effect.Effect<readonly string[], SourceError, SourceServices> =>
  Effect.gen(function* fromArchive() {
    const entries = yield* downloadEntries(declared);
    const found = yield* skillsIn(declared)(entries);
    const available = pipe(
      found,
      Arr.map(({ name }) => name),
    );
    const selected = yield* selectSkills({
      label: labelOf(declared),
      skills: declared.source.skills,
    })(available);
    yield* Effect.forEach(
      pipe(
        found,
        Arr.filter(({ name }) => Arr.contains(selected, name)),
      ),
      extractMissing(entries, directory),
      { concurrency: 1, discard: true },
    );
    yield* writeIndex(directory)(available);
    return selected;
  });

/**
 * Resolves a declared repository at a pinned commit to its selected skills, reusing the cache and
 * downloading only when needed.
 * @internal
 */
export const resolveSource =
  (cache: string) =>
  (declared: Declared): Effect.Effect<Resolved, SourceError, SourceServices> =>
    Effect.gen(function* resolve() {
      const path = yield* Path.Path;
      const directory = path.join(
        cache,
        ...Str.split(SEPARATOR)(declared.repository),
        declared.source.commit,
      );
      const cached = yield* cachedNames(declared, directory);
      const names = yield* Option.match(cached, {
        onNone: () => fetchNames(declared, directory),
        onSome: Effect.succeed,
      });
      return { repository: declared.repository, names, directory };
    });
