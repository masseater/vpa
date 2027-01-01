import { toJson } from "@r_masseater/quinvaro";
import type { defineTool, installAll, mergeOutcomes } from "@r_masseater/vpa";
import { Array as Arr, Effect, Equal, Option, Record as Rec, Schema, pipe } from "effect";

import { readsOf } from "./fallow-launch.ts";
import type { Launch } from "./fallow-launch.ts";
import type { FallowDiagnostic, FallowThresholdOverride } from "./fallow-notices.ts";
import type { Read } from "./fallow-report.ts";
import type { Settings } from "./settings.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @hime5 vpa-fallow.fallow-idle.settings-file */
const SETTINGS_FILE = "vite.config.ts";

/** @hime5 vpa-fallow.fallow-idle.advice */
const ADVICE =
  "It has to go from where it is written: the fallow key of vite.config.ts, or the package that adds it to this key. An entry for files that only a build makes has to go as well, because fallow skips what Git ignores.";

/** @hime5 vpa-fallow.fallow-idle.keys-by-kind */
const KEYS_BY_KIND: Readonly<Record<string, string>> = {
  "entry-pattern-redundant": "entry",
  "ignore-findings-pattern-unmatched": "ignoreFindings",
};

/** @hime5 vpa-fallow.fallow-idle.idle-limits */
const IDLE_LIMITS = "stale-threshold-override";

/** @hime5 vpa-fallow.fallow-idle.asked-at-once */
const ASKED_AT_ONCE = { concurrency: 4 };

/** @hime5 vpa-fallow.fallow-idle.health-settings */
const HealthSettings = Schema.Struct({ thresholdOverrides: Schema.Array(Schema.Unknown) });

const healthIn = Schema.decodeUnknownOption(HealthSettings);

const listIn = Schema.decodeUnknownOption(Schema.Array(Schema.Unknown));

const without = (launch: Launch, key: string, pattern: string): Launch => {
  const left = pipe(
    listIn(launch.settings[key]),
    Option.getOrElse((): readonly unknown[] => []),
    Arr.filter((entry) => entry !== pattern),
  );
  return { ...launch, settings: { ...launch.settings, [key]: left } };
};

const answersOf = (reads: readonly Read[]): readonly Read["answer"][] =>
  pipe(
    reads,
    Arr.map(({ answer }) => answer),
  );

const answersTheSame = (
  launch: Launch,
  reads: readonly Read[],
): Effect.Effect<boolean, ToolError, ToolServices> => {
  const runs = pipe(
    reads,
    Arr.map(({ args }) => args),
  );
  return readsOf(launch, runs).pipe(
    Effect.map((again) => Equal.equals(answersOf(again), answersOf(reads))),
  );
};

const isIdle =
  (launch: Launch, reads: readonly Read[]) =>
  (setting: FallowDiagnostic): Effect.Effect<boolean, ToolError, ToolServices> => {
    const silent = pipe(
      reads,
      Arr.filter(({ idle }) => !Arr.contains(idle, setting)),
    );
    return pipe(
      Rec.get(KEYS_BY_KIND, setting.kind),
      Option.match({
        onNone: () => Effect.succeed(true),
        onSome: (key) => answersTheSame(without(launch, key, setting.pattern ?? ""), silent),
      }),
    );
  };

const findingOf = ({ kind, message }: Omit<FallowDiagnostic, "path">): Finding => ({
  rule: kind,
  file: SETTINGS_FILE,
  message: `${message} ${ADVICE}`,
});

const limitsFinding =
  ({ health }: Settings) =>
  ({ override_index, dimension }: FallowThresholdOverride): Finding => {
    const entry = pipe(
      healthIn(health),
      Option.flatMap(({ thresholdOverrides }) => Arr.get(thresholdOverrides, override_index)),
      Option.getOrNull,
    );
    return findingOf({
      kind: IDLE_LIMITS,
      message: `health.thresholdOverrides entry ${toJson(entry)} changed no result with its ${dimension} limits in this run, so they have no effect.`,
    });
  };

/** @internal */
export const idleFindings = (
  launch: Launch,
  reads: readonly Read[],
): Effect.Effect<readonly Finding[], ToolError, ToolServices> => {
  const told = pipe(
    reads,
    Arr.flatMap(({ idle }) => idle),
    Arr.dedupe,
  );
  const limits = pipe(
    reads,
    Arr.flatMap(({ idleLimits }) => idleLimits),
    Arr.map(limitsFinding(launch.settings)),
  );
  return Effect.filter(told, isIdle(launch, reads), ASKED_AT_ONCE).pipe(
    Effect.map((idle) => pipe(idle, Arr.map(findingOf), Arr.appendAll(limits))),
  );
};
