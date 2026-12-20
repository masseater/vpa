import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Effect, Exit, Option, String as Str, pipe } from "effect";
import { boolean, constantFrom, integer, oneof, record, tuple } from "fast-check";

import type { ToolsSection } from "#/config/index.ts";

import { planTools } from "./plan.ts";

/** @hime5 vite-plus-adopt.test.plan.runs */
const RUNS = 100;

/** @hime5 vite-plus-adopt.test.plan.authority */
const AUTHORITY = "libs/vite-plus-adopt/AGENTS.md and masseater/masseater.dev#2281";

/** @hime5 vite-plus-adopt.test.plan.platforms */
const PLATFORMS: readonly string[] = [
  "linux-x64",
  "linux-arm64",
  "darwin-x64",
  "darwin-arm64",
  "win32-x64",
];

/** @hime5 vite-plus-adopt.test.plan.owners */
const OWNERS: readonly string[] = ["acme", "masseater", "open-telemetry", "tool-org"];

/** @hime5 vite-plus-adopt.test.plan.repos */
const REPOS: readonly string[] = ["demo", "weaver", "ripgrep", "cli"];

/** @hime5 vite-plus-adopt.test.plan.bins */
const BINS: readonly string[] = ["demo", "rg", "tool", "vpa-bin"];

/** @hime5 vite-plus-adopt.test.plan.max-version-part */
const MAX_VERSION_PART = 20;

/** @hime5 vite-plus-adopt.test.plan.zero */
const ZERO = 0;

/** @hime5 vite-plus-adopt.test.plan.one */
const ONE = 1;

/** @hime5 vite-plus-adopt.test.plan.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 vite-plus-adopt.test.plan.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

/** @hime5 vite-plus-adopt.test.plan.valid-plan */
interface ValidPlan {
  readonly owner: string;
  readonly repo: string;
  readonly version: string;
  readonly platform: string;
  readonly mode: "listed" | "fixed-github" | "fixed-custom" | "fixed-missing-platform";
  readonly bin: readonly string[];
}

/** @hime5 vite-plus-adopt.test.plan.invalid-plan */
interface InvalidPlan {
  readonly repo: string;
  readonly version: string;
  readonly platform: string;
  readonly hasCustomBase: boolean;
  readonly hasAssets: boolean;
}

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkField = ({ observations, checkpoint, law, expected }: FieldCheck): Verdict =>
  differs(checkpoint, law, observedAt(observations, checkpoint), expected) ?? pass;

/** @hime5 vite-plus-adopt.test.plan.version-arb */
const versionArb = record({
  major: integer({ min: ZERO, max: MAX_VERSION_PART }),
  minor: integer({ min: ZERO, max: MAX_VERSION_PART }),
  patch: integer({ min: ZERO, max: MAX_VERSION_PART }),
}).map(({ major, minor, patch }) => `${String(major)}.${String(minor)}.${String(patch)}`);

/** @hime5 vite-plus-adopt.test.plan.platform-arb */
const platformArb = constantFrom(...PLATFORMS);

/** @hime5 vite-plus-adopt.test.plan.bins-arb */
const binsArb = oneof(
  constantFrom<readonly string[]>([]),
  tuple(constantFrom(...BINS)),
  tuple(constantFrom(...BINS), constantFrom(...BINS)),
);

const otherPlatformOf = (platform: string): string => {
  if (platform === "linux-x64") {
    return "darwin-arm64";
  }
  return "linux-x64";
};

const withOptionalBin = (
  entry: ToolsSection[string],
  bin: readonly string[],
): ToolsSection[string] => {
  if (!Arr.isReadonlyArrayNonEmpty(bin)) {
    return entry;
  }
  return { ...entry, bin };
};

const sectionForValidPlan = (plan: ValidPlan): ToolsSection => {
  if (plan.mode === "listed") {
    return {
      [`${plan.owner}/${plan.repo}`]: withOptionalBin({ version: plan.version }, plan.bin),
    };
  }
  if (plan.mode === "fixed-github") {
    return {
      [`${plan.owner}/${plan.repo}`]: withOptionalBin(
        {
          version: plan.version,
          assets: { [plan.platform]: `${plan.repo}-{version}.tar.gz` },
        },
        plan.bin,
      ),
    };
  }
  if (plan.mode === "fixed-custom") {
    return {
      [plan.repo]: withOptionalBin(
        {
          version: plan.version,
          base: "https://downloads.example.com/{version}",
          assets: { [plan.platform]: `${plan.repo}-{version}.tar.gz` },
        },
        plan.bin,
      ),
    };
  }
  return {
    [`${plan.owner}/${plan.repo}`]: withOptionalBin(
      {
        version: plan.version,
        assets: { [otherPlatformOf(plan.platform)]: `${plan.repo}-{version}.tar.gz` },
      },
      plan.bin,
    ),
  };
};

const expectedPhraseOf = (hasAssets: boolean): string => {
  if (hasAssets) {
    return 'needs a "base" URL';
  }
  return 'needs "assets"';
};

const sectionForInvalidPlan = (plan: InvalidPlan): ToolsSection => {
  if (plan.hasCustomBase) {
    return {
      [plan.repo]: {
        version: plan.version,
        base: "https://example.com/{version}",
      },
    };
  }
  if (plan.hasAssets) {
    return {
      [plan.repo]: {
        version: plan.version,
        assets: { [plan.platform]: `${plan.repo}-{version}.tar.gz` },
      },
    };
  }
  return { [plan.repo]: { version: plan.version } };
};

const failureMessageOf = <Error>(exit: Exit.Exit<unknown, Error>): string => {
  if (Exit.isFailure(exit)) {
    return String(exit.cause);
  }
  return "";
};

const expectedBinsOf = (plan: ValidPlan): readonly string[] => {
  if (plan.bin.length === ZERO) {
    return [plan.repo];
  }
  return [...plan.bin];
};

oracleProperty({
  id: "vite-plus-adopt.plan-tools.valid-entries",
  owns: ["src/install-tools/plan.ts#planTools"],
  law: {
    statement:
      "planTools plans a GitHub owner/repo without assets with url Option.none(), renders {version} in base and asset templates when assets include the current platform, omits fixed tools lacking the current platform, and defaults bins to the repository name.",
    authority: AUTHORITY,
    limits:
      "Evaluated over single-entry valid ToolsSection records across the five supported platforms.",
  },
  histories: {
    arbitrary: record({
      owner: constantFrom(...OWNERS),
      repo: constantFrom(...REPOS),
      version: versionArb,
      platform: platformArb,
      mode: constantFrom("listed", "fixed-github", "fixed-custom", "fixed-missing-platform"),
      bin: binsArb,
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    const expectedBins = expectedBinsOf(plan);
    if (plan.mode === "listed") {
      return [
        {
          name: `${plan.owner}/${plan.repo}`,
          version: plan.version,
          platform: plan.platform,
          url: "",
          bins: [...expectedBins],
        },
      ];
    }
    if (plan.mode === "fixed-missing-platform") {
      return [];
    }
    if (plan.mode === "fixed-github") {
      const name = `${plan.owner}/${plan.repo}`;
      return [
        {
          name,
          version: plan.version,
          platform: plan.platform,
          url: `https://github.com/${name}/releases/download/v${plan.version}/${plan.repo}-${plan.version}.tar.gz`,
          bins: [...expectedBins],
        },
      ];
    }
    return [
      {
        name: plan.repo,
        version: plan.version,
        platform: plan.platform,
        url: `https://downloads.example.com/${plan.version}/${plan.repo}-${plan.version}.tar.gz`,
        bins: [...expectedBins],
      },
    ];
  },
  driver: (plan, observe) =>
    planTools(sectionForValidPlan(plan), plan.platform).pipe(
      Effect.tap((planned) =>
        Effect.sync(() => {
          const observed = pipe(
            planned,
            Arr.map((entry) => ({
              name: entry.name,
              version: entry.version,
              platform: entry.platform,
              url: Option.getOrElse(entry.url, () => ""),
              bins: [...entry.bins],
            })),
          );
          observe("planned", observed);
        }),
      ),
      Effect.asVoid,
      Effect.runPromise,
    ),
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "planned",
      law: "planTools matches expected plan entries",
      expected,
    }),
});

oracleProperty({
  id: "vite-plus-adopt.plan-tools.invalid-entries",
  owns: ["src/install-tools/plan.ts#planTools"],
  law: {
    statement:
      "planTools fails asking for assets when a non-GitHub or custom-base tool omits assets, and fails asking for a base URL when a non-GitHub tool provides assets without base.",
    authority: AUTHORITY,
    limits: "Evaluated on single-entry invalid tool definitions across supported platforms.",
  },
  histories: {
    arbitrary: record({
      repo: constantFrom(...REPOS),
      version: versionArb,
      platform: platformArb,
      hasCustomBase: boolean(),
      hasAssets: boolean(),
    }).filter(({ hasCustomBase, hasAssets }) => !(hasCustomBase && hasAssets)),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    failed: true,
    expectedPhrase: expectedPhraseOf(plan.hasAssets),
  }),
  driver: (plan, observe) =>
    planTools(sectionForInvalidPlan(plan), plan.platform).pipe(
      Effect.exit,
      Effect.tap((exit) =>
        Effect.sync(() => {
          const message = failureMessageOf(exit);
          observe("result", {
            failed: Exit.isFailure(exit),
            hasExpectedPhrase: Str.includes(expectedPhraseOf(plan.hasAssets))(message),
          });
        }),
      ),
      Effect.asVoid,
      Effect.runPromise,
    ),
  check: (_plan, observations, expected) =>
    checkField({
      observations,
      checkpoint: "result",
      law: `planTools rejects invalid tool config with ${expected.expectedPhrase}`,
      expected: { failed: expected.failed, hasExpectedPhrase: true },
    }),
});
