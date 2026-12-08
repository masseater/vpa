import { Array as Arr, Effect, FileSystem, Option, Path, pipe } from "effect";

import type { Check } from "#/check/index.ts";
import { reportOf } from "#/report.ts";
import type { Finding, Report } from "#/report.ts";

import { plannedTools } from "./install-tools.ts";
import type { Planned } from "./plan.ts";

/**
 * Path segments of the folder where package managers link executables.
 * @hime5 vite-plus-adopt.linked-check.bin-directory
 */
const BIN_DIRECTORY = ["node_modules", ".bin"];

/**
 * Suffix of the launcher scripts linked on Windows.
 * @hime5 vite-plus-adopt.linked-check.windows-launcher
 */
const WINDOWS_LAUNCHER = ".cmd";

/**
 * How many link checks run at the same time.
 * @hime5 vite-plus-adopt.linked-check.concurrency
 */
const CONCURRENCY = 4;

/** File name a linked executable has on the current platform. */
const entryOf = (name: string): string => {
  if (process.platform === "win32") {
    return `${name}${WINDOWS_LAUNCHER}`;
  }
  return name;
};

/** Finds the planned executables that have no link in the repository root's bin folder. */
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

/**
 * Explanation shown for an unlinked tool, saying why it matters and how to link it again.
 * @hime5 vite-plus-adopt.linked-check.message
 */
const MESSAGE =
  'This tool from "tools" in vite.config.ts is not linked, so a task that runs it gets another copy from PATH or none. A package manager command that skips the prepare script, such as an update, removes these links. Run vp exec msch --prepare to link them again.';

/** Reports one executable that is not linked. */
const findingOf = (name: string): Finding => ({
  rule: "unlinked-tool",
  file: Arr.join([...BIN_DIRECTORY, entryOf(name)], "/"),
  message: MESSAGE,
});

/** Collects the findings for every unlinked executable into one report. */
const linkedReport = (missing: readonly string[]): Report =>
  reportOf(
    pipe(
      missing,
      Arr.map((name) => findingOf(name)),
    ),
  );

/**
 * Check that every tool declared in vite.config.ts is linked into the bin folder, since some
 * package manager commands remove those links.
 * @internal
 */
export const toolsLinkedCheck: Check = ({ root }) =>
  plannedTools(root).pipe(
    Effect.flatMap(
      Option.match({
        onNone: () => Effect.succeedNone,
        onSome: (planned) =>
          missingIn(root)(planned).pipe(
            Effect.map((missing) => Option.some(linkedReport(missing))),
          ),
      }),
    ),
  );
