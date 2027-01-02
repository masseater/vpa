import { PACKAGE_JSON_FILE } from "@r_masseater/glossary";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { launchIn, readsOf } from "#/fallow-launch.ts";
import type { Launch } from "#/fallow-launch.ts";
import type { Read } from "#/read-report/index.ts";
import { withoutWrittenClasses } from "#/read-report/index.ts";
import type { Finding, Outcome, ToolError, ToolServices } from "#/tool-types.ts";

import { givenIn, isAsked, isAskedAmong } from "./fallow-given.ts";
import type { Given, ToolContext } from "./fallow-given.ts";
import { idleFindings } from "./fallow-idle.ts";
import { RUNS } from "./fallow-runs.ts";
import { suppressionFindings } from "./fallow-suppressions.ts";

/** @hime5 vpa-fallow.fallow-check.no-files */
const NO_FILES = 0;

/** @hime5 vpa-fallow.fallow-check.not-installed */
const NOT_INSTALLED: Outcome = {
  findings: [
    {
      rule: "not-installed",
      file: PACKAGE_JSON_FILE,
      message:
        "fallow is not installed beside vite.config.ts. Add fallow to the devDependencies there and run vp install.",
    },
  ],
};

const inspected = (reads: readonly Read[], given: Option.Option<Given>): Option.Option<number> =>
  pipe(
    reads,
    Arr.findFirst(({ hasSources }) => hasSources),
    Option.match({
      onNone: () => Option.some(NO_FILES),
      onSome: () =>
        pipe(
          given,
          Option.map(({ count }) => count),
        ),
    }),
  );

const findingsOf = (reads: readonly Read[], given: Option.Option<Given>): readonly Finding[] => {
  const results = pipe(
    reads,
    Arr.flatMap(({ results: found, involved }) =>
      pipe(found, Arr.filter(isAskedAmong(given, involved))),
    ),
  );
  const notes = pipe(
    reads,
    Arr.flatMap((read) => read.notes),
  );
  return Arr.dedupe([...results, ...notes]);
};

const outcomeOf = Effect.fn(function* outcomeOf(
  context: ToolContext,
  launch: Launch,
): Effect.fn.Return<Outcome, ToolError, ToolServices> {
  const [reads, given, suppressions] = yield* Effect.all(
    [readsOf(launch, RUNS), givenIn(context, launch), suppressionFindings(launch)],
    { concurrency: "unbounded" },
  );
  const idle = yield* idleFindings(launch, reads);
  const findings = yield* withoutWrittenClasses(context.root, reads, findingsOf(reads, given));
  const hidden = pipe(suppressions, Arr.filter(isAsked(given)));
  return {
    findings: [...findings, ...hidden, ...idle],
    files: Option.getOrUndefined(inspected(reads, given)),
  };
});

/** @internal */
export const fallowCheck: (
  context: ToolContext,
) => Effect.Effect<Outcome, ToolError, ToolServices> = Effect.fn(function* fallowCheck(
  context: ToolContext,
): Effect.fn.Return<Outcome, ToolError, ToolServices> {
  const launch = yield* launchIn(context.root, context.settings);
  return yield* Option.match(launch, {
    onNone: () => Effect.succeed(NOT_INSTALLED),
    onSome: (installed) => outcomeOf(context, installed),
  });
});
