import { Array as Arr, Effect, FileSystem, Option, Path, pipe } from "effect";

import type { Check } from "#/entities/check/index.ts";
import type { Report } from "#/shared/lib/report.ts";

import { plannedTools } from "./install-tools.ts";
import type { Planned } from "./plan.ts";

const BIN_DIRECTORY = ["node_modules", ".bin"];
const WINDOWS_LAUNCHER = ".cmd";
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
      const isLinked = (name: string): Effect.Effect<boolean> =>
        fs
          .exists(path.join(root, ...BIN_DIRECTORY, entryOf(name)))
          .pipe(Effect.orElseSucceed(() => false));
      const linked = yield* Effect.forEach(bins, (name) => isLinked(name), {
        concurrency: CONCURRENCY,
      });
      return pipe(
        Arr.zip(bins, linked),
        Arr.filter(([, exists]) => !exists),
        Arr.map(([name]) => name),
      );
    });

const messageOf = (missing: readonly string[]): string =>
  `${Arr.join(missing, ", ")} from "tools" in vite.config.ts is not linked into node_modules/.bin, so a task that runs it gets another copy from PATH or none. A package manager command that skips the prepare script, such as an update, removes these links. Run vp exec msch --prepare to link them again.`;

const reportOf = (missing: readonly string[]): Report => {
  if (Arr.isReadonlyArrayEmpty(missing)) {
    return { valid: true, output: "" };
  }
  return { valid: false, output: messageOf(missing) };
};

/** @internal */
export const toolsLinkedCheck: Check = ({ root }) =>
  plannedTools(root).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeedNone,
        onSome: (planned) =>
          missingIn(root)(planned).pipe(Effect.map((missing) => Option.some(reportOf(missing)))),
      }),
    ),
  );
