import { givenFiles, listGitFiles } from "@r_masseater/vpa";
import type { defineTool } from "@r_masseater/vpa";
import { Array as Arr, Effect, HashSet, Option, pipe } from "effect";

import { RUNS, launchIn, readsOf } from "#/fallow-launch.ts";
import type { Launch } from "#/fallow-launch.ts";
import type { Read } from "#/read-report/index.ts";
import { withoutWrittenClasses } from "#/read-report/index.ts";
import type { Settings } from "#/settings.ts";
import type { Finding, Outcome, ToolError, ToolServices } from "#/tool-types.ts";

import { analyzedFiles } from "./fallow-files.ts";
import { idleFindings } from "./fallow-idle.ts";
import { suppressionFindings } from "./fallow-suppressions.ts";

type ToolContext = Parameters<
  NonNullable<Parameters<typeof defineTool<string, Settings, unknown>>[0]["check"]>
>[0];

/** @hime5 vpa-fallow.fallow-check.given */
interface Given {
  readonly files: HashSet.HashSet<string>;
  readonly count: number;
}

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

const givenIn = (
  context: ToolContext,
  launch: Launch,
): Effect.Effect<Option.Option<Given>, ToolError, ToolServices> =>
  Arr.match(context.arguments, {
    onEmpty: () => Effect.succeedNone,
    onNonEmpty: () =>
      Effect.gen(function* given() {
        const [analyzed, listed] = yield* Effect.all(
          [analyzedFiles(launch), listGitFiles(context.root, [])],
          { concurrency: "unbounded" },
        );
        const targets = HashSet.fromIterable(analyzed);
        const isTarget = (file: string): boolean => HashSet.has(targets, file);
        const files = yield* givenFiles({ context, listed, isTarget });
        const count = pipe(files, Arr.filter(isTarget), Arr.length);
        return { files: HashSet.fromIterable([ROOT, ...files]), count };
      }).pipe(Effect.asSome),
  });

const isAsked =
  (given: Option.Option<Given>) =>
  ({ file }: Finding): boolean =>
    Option.match(given, { onNone: () => true, onSome: ({ files }) => HashSet.has(files, file) });

const inspected = (reads: readonly Read[], given: Option.Option<Given>): Outcome["files"] =>
  pipe(
    reads,
    Arr.findFirst(({ hasSources }) => hasSources),
    Option.match({
      onNone: () => NO_FILES,
      onSome: () =>
        pipe(
          given,
          Option.map(({ count }) => count),
          Option.getOrUndefined,
        ),
    }),
  );

const findingsOf = (reads: readonly Read[], given: Option.Option<Given>): readonly Finding[] => {
  const results = pipe(
    reads,
    Arr.flatMap((read) => read.results),
    Arr.filter(isAsked(given)),
  );
  const notes = pipe(
    reads,
    Arr.flatMap((read) => read.notes),
  );
  return Arr.dedupe([...results, ...notes]);
};

const outcomeOf = (
  context: ToolContext,
  launch: Launch,
): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* outcome() {
    const [reads, given, suppressions] = yield* Effect.all(
      [readsOf(launch, RUNS), givenIn(context, launch), suppressionFindings(launch)],
      { concurrency: "unbounded" },
    );
    const idle = yield* idleFindings(launch, reads);
    const findings = yield* withoutWrittenClasses(context.root, reads, findingsOf(reads, given));
    const hidden = pipe(suppressions, Arr.filter(isAsked(given)));
    return { findings: [...findings, ...hidden, ...idle], files: inspected(reads, given) };
  });

/** @internal */
export const fallowCheck = (
  context: ToolContext,
): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* check() {
    const launch = yield* launchIn(context.root, context.settings);
    return yield* Option.match(launch, {
      onNone: () => Effect.succeed(NOT_INSTALLED),
      onSome: (installed) => outcomeOf(context, installed),
    });
  });
