import { listGitFiles } from "@r_masseater/vpa";
import type { defineTool, installAll, mergeOutcomes } from "@r_masseater/vpa";
import { Array as Arr, Effect, FileSystem, HashSet, Option, Path, pipe } from "effect";

import { idleFindings } from "./fallow-idle.ts";
import { RUNS, readsOf } from "./fallow-launch.ts";
import type { Launch } from "./fallow-launch.ts";
import type { Read } from "./fallow-report.ts";
import type { Settings } from "./settings.ts";

type Outcome = ReturnType<typeof mergeOutcomes>;

type Finding = Outcome["findings"][number];

type ToolContext = Parameters<
  NonNullable<Parameters<typeof defineTool<string, Settings, unknown>>[0]["check"]>
>[0];

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @hime5 vpa-fallow.fallow-check.given-files */
type GivenFiles = Option.Option<readonly string[]>;

/** @hime5 vpa-fallow.fallow-check.launcher */
const LAUNCHER = "node_modules/fallow/bin/fallow";

/** @hime5 vpa-fallow.fallow-check.root */
const ROOT = ".";

/** @hime5 vpa-fallow.fallow-check.no-files */
const NO_FILES = 0;

/** @hime5 vpa-fallow.fallow-check.not-installed */
const NOT_INSTALLED: Outcome = {
  findings: [
    {
      rule: "not-installed",
      file: "package.json",
      message:
        "fallow is not installed beside vite.config.ts. Add fallow to the devDependencies there and run vp install.",
    },
  ],
};

const givenFiles = (
  root: string,
  pathspecs: readonly string[],
): Effect.Effect<GivenFiles, ToolError, ToolServices> =>
  Arr.match(pathspecs, {
    onEmpty: () => Effect.succeedNone,
    onNonEmpty: (given) => listGitFiles(root, given).pipe(Effect.asSome),
  });

const selectedBy = (given: GivenFiles): ((finding: Finding) => boolean) =>
  Option.match(given, {
    onNone: () => () => true,
    onSome: (files) => {
      const selected = HashSet.fromIterable([ROOT, ...files]);
      return ({ file }) => HashSet.has(selected, file);
    },
  });

const inspected = (reads: readonly Read[], given: GivenFiles): Outcome["files"] =>
  pipe(
    reads,
    Arr.findFirst(({ hasSources }) => hasSources),
    Option.match({
      onNone: () => NO_FILES,
      onSome: () => pipe(given, Option.map(Arr.length), Option.getOrUndefined),
    }),
  );

const findingsOf = (reads: readonly Read[], given: GivenFiles): readonly Finding[] => {
  const results = pipe(
    reads,
    Arr.flatMap((read) => read.results),
    Arr.filter(selectedBy(given)),
  );
  const notes = pipe(
    reads,
    Arr.flatMap((read) => read.notes),
  );
  return Arr.dedupe([...results, ...notes]);
};

const outcomeOf = (
  launch: Launch,
  given: GivenFiles,
): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* outcome() {
    const reads = yield* readsOf(launch, RUNS);
    const idle = yield* idleFindings(launch, reads);
    return { findings: [...findingsOf(reads, given), ...idle], files: inspected(reads, given) };
  });

/** @internal */
export const fallowCheck = ({
  root,
  settings,
  arguments: pathspecs,
}: ToolContext): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* check() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const launcher = path.join(root, LAUNCHER);
    const isInstalled = yield* fs.exists(launcher);
    if (!isInstalled) {
      return NOT_INSTALLED;
    }
    const given = yield* givenFiles(root, pathspecs);
    return yield* outcomeOf({ root, launcher, settings }, given);
  });
