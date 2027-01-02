import { toPosix } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, FileSystem, Option, Path, Predicate, String as Str } from "effect";

import type { Settings } from "#/settings.ts";

import { binDirectory, entryNameOf, targetOf } from "./bin-entry.ts";
import { archiveDirectory } from "./plan.ts";
import type { Planned } from "./plan.ts";
import { plannedTools } from "./planned-tools.ts";

/** @hime5 vpa-dependencies.linked-check.concurrency */
const CONCURRENCY = 4;

const isInArchiveOf = (planned: Planned): ((file: string) => boolean) => {
  const sha256 = Option.getOrElse(planned.sha256, () => "");
  return Predicate.and(
    Str.includes(`/${planned.name}/${sha256}`),
    Str.includes(`/${archiveDirectory(planned)}/`),
  );
};

const isUnlinked = (
  root: string,
  planned: Planned,
): ((bin: string) => Effect.Effect<boolean, never, FileSystem.FileSystem | Path.Path>) =>
  Effect.fn(function* unlinked(
    bin: string,
  ): Effect.fn.Return<boolean, never, FileSystem.FileSystem | Path.Path> {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* binDirectory(root);
    const target = yield* targetOf(path.join(directory, entryNameOf(bin)));
    const isInArchive = isInArchiveOf(planned);
    const linked = yield* target.pipe(
      Option.filter((file) => isInArchive(toPosix(file))),
      Option.match({
        onNone: () => Effect.succeed(false),
        onSome: (file) =>
          fs.exists(file).pipe(
            Effect.tapError(Effect.logDebug),
            Effect.orElseSucceed(() => false),
          ),
      }),
    );
    return !linked;
  });

const unlinkedOf =
  (root: string) =>
  (planned: Planned): Effect.Effect<readonly string[], never, FileSystem.FileSystem | Path.Path> =>
    Effect.filter(planned.bins, isUnlinked(root, planned), { concurrency: CONCURRENCY });

/** @stability experimental */
export const unlinkedTools = (
  root: string,
  settings: Settings,
): Effect.Effect<readonly string[], never, FileSystem.FileSystem | Path.Path> =>
  plannedTools(settings).pipe(
    Effect.map(Option.getOrElse((): readonly Planned[] => [])),
    Effect.orElseSucceed((): readonly Planned[] => []),
    Effect.flatMap((planned) =>
      Effect.forEach(planned, unlinkedOf(root), { concurrency: CONCURRENCY }),
    ),
    Effect.map(Arr.flatten),
  );
