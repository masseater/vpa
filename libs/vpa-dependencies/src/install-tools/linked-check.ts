import { Array as Arr, Effect, FileSystem, Option, Path, pipe } from "effect";

import type { Settings } from "#/settings.ts";

import { plannedTools } from "./install-tools.ts";
import type { Planned } from "./plan.ts";

/** @hime5 vpa-dependencies.linked-check.bin-directory */
const BIN_DIRECTORY = ["node_modules", ".bin"];

/** @hime5 vpa-dependencies.linked-check.windows-launcher */
const WINDOWS_LAUNCHER = ".cmd";

/** @hime5 vpa-dependencies.linked-check.concurrency */
const CONCURRENCY = 4;

const entryOf = (name: string): string => {
  if (process.platform === "win32") {
    return `${name}${WINDOWS_LAUNCHER}`;
  }
  return name;
};

const missingIn =
  (root: string) =>
  (
    planned: readonly Planned[],
  ): Effect.Effect<readonly string[], never, FileSystem.FileSystem | Path.Path> =>
    Effect.gen(function* missing() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const bins = pipe(
        planned,
        Arr.flatMap(({ bins: names }) => names),
      );
      const isLinked = (name: string): Effect.Effect<boolean> => {
        const entry = path.join(root, ...BIN_DIRECTORY, entryOf(name));
        return fs.exists(entry).pipe(Effect.orElseSucceed(() => false));
      };
      const linked = yield* Effect.forEach(bins, (name) => isLinked(name), {
        concurrency: CONCURRENCY,
      });
      return pipe(
        Arr.zip(bins, linked),
        Arr.filter(([, exists]) => !exists),
        Arr.map(([name]) => name),
      );
    });

/** @stability experimental */
export const unlinkedTools = (
  root: string,
  settings: Settings,
): Effect.Effect<readonly string[], never, FileSystem.FileSystem | Path.Path> =>
  plannedTools(settings).pipe(
    Effect.orElseSucceed(() => Option.none<readonly Planned[]>()),
    Effect.map(Option.getOrElse((): readonly Planned[] => [])),
    Effect.flatMap(missingIn(root)),
  );
