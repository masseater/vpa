import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import {
  Array as Arr,
  Effect,
  Exit,
  Fiber,
  Function as Fn,
  Option,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import { boolean, constantFrom, integer, oneof, record, subarray, tuple } from "fast-check";

import type { Settings } from "#/settings.ts";

import { planTools } from "./plan.ts";

/** @hime5 vpa-dependencies.test.plan.runs */
const RUNS = 100;

/** @hime5 vpa-dependencies.test.plan.authority */
const AUTHORITY = "libs/vpa-dependencies/AGENTS.md and masseater/masseater.dev#2281";

/** @hime5 vpa-dependencies.test.plan.platforms */
const PLATFORMS: readonly string[] = [
  "linux-x64",
  "linux-arm64",
  "darwin-x64",
  "darwin-arm64",
  "win32-x64",
];

/** @hime5 vpa-dependencies.test.plan.owners */
const OWNERS: readonly string[] = ["acme", "masseater", "open-telemetry", "tool-org"];

/** @hime5 vpa-dependencies.test.plan.repos */
const REPOS: readonly string[] = ["demo", "weaver", "ripgrep", "cli"];

/** @hime5 vpa-dependencies.test.plan.invalid-names */
const INVALID_NAMES: readonly string[] = [...REPOS, "acme/demo"];

/** @hime5 vpa-dependencies.test.plan.bins */
const BINS: readonly string[] = ["demo", "rg", "tool", "vpa-bin"];

/** @hime5 vpa-dependencies.test.plan.claimed-bins */
const CLAIMED_BINS: readonly string[] = ["demo", "Demo", "rg", "constructor"];

/** @hime5 vpa-dependencies.test.plan.max-version-part */
const MAX_VERSION_PART = 20;

/** @hime5 vpa-dependencies.test.plan.lowest-version-part */
const LOWEST_VERSION_PART = 0;

/** @hime5 vpa-dependencies.test.plan.no-commands */
const NO_COMMANDS = 0;

/** @hime5 vpa-dependencies.test.plan.regression-seed */
const REGRESSION_SEED = 1;

/** @hime5 vpa-dependencies.test.plan.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [REGRESSION_SEED];

/** @hime5 vpa-dependencies.test.plan.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

/** @hime5 vpa-dependencies.test.plan.valid-plan */
interface ValidPlan {
  readonly owner: string;
  readonly repo: string;
  readonly version: string;
  readonly platform: string;
  readonly mode: "listed" | "fixed-github" | "fixed-custom" | "fixed-missing-platform";
  readonly bin: readonly string[];
}

/** @hime5 vpa-dependencies.test.plan.invalid-plan */
interface InvalidPlan {
  readonly repo: string;
  readonly version: string;
  readonly platform: string;
  readonly hasCustomBase: boolean;
  readonly hasAssets: boolean;
}

/** @hime5 vpa-dependencies.test.plan.valued-plan */
interface ValuedPlan {
  readonly platform: string;
  readonly isListed: boolean;
  readonly isValued: boolean;
  readonly isAlike: boolean;
  readonly files: readonly string[];
  readonly values: readonly string[];
}

/** @hime5 vpa-dependencies.test.plan.claims */
interface Claims {
  readonly first: readonly [string, string];
  readonly second: readonly [string, string];
  readonly isSecondHere: boolean;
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

/** @hime5 vpa-dependencies.test.plan.version-arb */
const versionArb = record({
  major: integer({ min: LOWEST_VERSION_PART, max: MAX_VERSION_PART }),
  minor: integer({ min: LOWEST_VERSION_PART, max: MAX_VERSION_PART }),
  patch: integer({ min: LOWEST_VERSION_PART, max: MAX_VERSION_PART }),
}).map(({ major, minor, patch }) => `${String(major)}.${String(minor)}.${String(patch)}`);

/** @hime5 vpa-dependencies.test.plan.platform-arb */
const platformArb = constantFrom(...PLATFORMS);

/** @hime5 vpa-dependencies.test.plan.bins-arb */
const binsArb = oneof(
  constantFrom<readonly string[]>([]),
  tuple(constantFrom(...BINS)),
  tuple(constantFrom(...BINS), constantFrom(...BINS)),
);

/** @hime5 vpa-dependencies.test.plan.claimed-bins-arb */
const claimedBinsArb = tuple(constantFrom(...CLAIMED_BINS), constantFrom(...CLAIMED_BINS));

const otherPlatformOf = (platform: string): string => {
  if (platform === "linux-x64") {
    return "darwin-arm64";
  }
  return "linux-x64";
};

const withOptionalBin = (entry: Settings[string], bin: readonly string[]): Settings[string] => {
  if (!Arr.isReadonlyArrayNonEmpty(bin)) {
    return entry;
  }
  return { ...entry, bin };
};

const sectionForValidPlan = (plan: ValidPlan): Settings => {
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

const sectionForInvalidPlan = (plan: InvalidPlan): Settings => {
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

/** @hime5 vpa-dependencies.test.plan.sha256-length */
const SHA256_LENGTH = 64;

const sha256For = (platform: string): string =>
  pipe(Str.replaceAll(/[^a-f0-9]/gu, "")(platform), Str.padEnd(SHA256_LENGTH, "0"));

const fileFor = (platform: string): string => `demo-${platform}.tar.gz`;

const valuedPlatforms = ({ isAlike, files, values }: ValuedPlan): readonly string[] => {
  if (isAlike) {
    return files;
  }
  return values;
};

const forEachOf = (
  platforms: readonly string[],
  textFor: (platform: string) => string,
): Readonly<Record<string, string>> =>
  pipe(
    platforms,
    Arr.map((platform) => [platform, textFor(platform)] as const),
    Rec.fromEntries,
  );

const withFiles = (source: Settings[string], plan: ValuedPlan): Settings[string] => {
  if (plan.isListed) {
    return source;
  }
  return { ...source, assets: forEachOf(plan.files, fileFor) };
};

const withValues = (source: Settings[string], plan: ValuedPlan): Settings[string] => {
  if (!plan.isValued) {
    return source;
  }
  return { ...source, sha256: forEachOf(valuedPlatforms(plan), sha256For) };
};

const sectionForValuedPlan = (plan: ValuedPlan): Settings => ({
  "acme/demo": withValues(withFiles({ version: "1.2.3" }, plan), plan),
});

const complainsAbout = (plan: ValuedPlan): readonly string[] => {
  const { platform, files, isListed, isValued } = plan;
  const values = valuedPlatforms(plan);
  const isMissing = !Arr.contains(values, platform);
  if (isListed && isValued && isMissing) {
    return ["acme/demo", platform];
  }
  const differing = pipe(
    PLATFORMS,
    Arr.filter((each) => Arr.contains(files, each) !== Arr.contains(values, each)),
  );
  if (!isListed && isValued && Arr.isReadonlyArrayNonEmpty(differing)) {
    return ["acme/demo", ...differing];
  }
  return [];
};

const expectedOf = (plan: ValuedPlan): readonly unknown[] => {
  const { platform, files, isListed, isValued } = plan;
  if (Arr.isReadonlyArrayNonEmpty(complainsAbout(plan))) {
    return [];
  }
  if (!isListed && !Arr.contains(files, platform)) {
    return [];
  }
  const url = pipe(
    `https://github.com/acme/demo/releases/download/v1.2.3/${fileFor(platform)}`,
    Option.liftPredicate(() => !isListed),
    Option.getOrElse(() => ""),
  );
  const sha256 = pipe(
    sha256For(platform),
    Option.liftPredicate(() => isValued),
    Option.getOrElse(() => ""),
  );
  return [{ name: "acme/demo", version: "1.2.3", platform, url, sha256, bins: ["demo"] }];
};

const claimedPlatform = (isHere: boolean): string => {
  if (isHere) {
    return "linux-x64";
  }
  return "darwin-arm64";
};

const sectionForClaims = ({ first, second, isSecondHere }: Claims): Settings => ({
  "acme/first": { version: "1.0.0", bin: first },
  "acme/second": {
    version: "2.0.0",
    bin: second,
    assets: { [claimedPlatform(isSecondHere)]: "second.tar.gz" },
  },
});

const sharesName = ({ first, second, isSecondHere }: Claims): boolean => {
  const claimed = pipe(first, Arr.map(Str.toLowerCase));
  return (
    isSecondHere &&
    pipe(
      second,
      Arr.some((bin) => Arr.contains(claimed, Str.toLowerCase(bin))),
    )
  );
};

const plannedIn = (
  section: Settings,
  platform: string,
): Effect.Effect<Exit.Exit<unknown, unknown>> =>
  Effect.suspend(() => planTools(section, platform)).pipe(
    Effect.map(
      Arr.map((entry) => ({
        name: entry.name,
        version: entry.version,
        platform: entry.platform,
        url: Option.getOrElse(entry.url, () => ""),
        sha256: Option.getOrElse(entry.sha256, () => ""),
        bins: [...entry.bins],
      })),
    ),
    Effect.forkChild,
    Effect.flatMap(Fiber.await),
  );

const isInvalid = ({ repo, hasCustomBase, hasAssets }: InvalidPlan): boolean => {
  if (Str.includes("/")(repo)) {
    return hasCustomBase && !hasAssets;
  }
  return !(hasCustomBase && hasAssets);
};

const failureMessageOf = <Error>(exit: Exit.Exit<unknown, Error>): string => {
  if (Exit.isFailure(exit)) {
    return String(exit.cause);
  }
  return "";
};

const expectedBinsOf = (plan: ValidPlan): readonly string[] => {
  if (plan.bin.length === NO_COMMANDS) {
    return [plan.repo];
  }
  return [...plan.bin];
};

oracleProperty({
  id: "vpa-dependencies.plan-tools.valid-entries",
  owns: ["src/install-tools/plan.ts#planTools"],
  law: {
    statement:
      "planTools plans a GitHub owner/repo without assets with url Option.none(), renders {version} in base and asset templates when assets include the current platform, omits fixed tools lacking the current platform, and defaults bins to the repository name.",
    authority: AUTHORITY,
    limits:
      "Evaluated over single-entry valid Settings records across the five supported platforms.",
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
          sha256: "",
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
          sha256: "",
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
        sha256: "",
        bins: [...expectedBins],
      },
    ];
  },
  driver: (plan, observe) =>
    plannedIn(sectionForValidPlan(plan), plan.platform).pipe(
      Effect.tap((exit) =>
        Effect.sync(() => {
          observe("planned", Exit.match(exit, { onSuccess: Fn.identity, onFailure: String }));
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
  id: "vpa-dependencies.plan-tools.invalid-entries",
  owns: ["src/install-tools/plan.ts#planTools"],
  law: {
    statement:
      "planTools fails asking for assets when a non-GitHub or custom-base tool omits assets, and fails asking for a base URL when a non-GitHub tool provides assets without base.",
    authority: AUTHORITY,
    limits: "Evaluated on single-entry invalid tool definitions across supported platforms.",
  },
  histories: {
    arbitrary: record({
      repo: constantFrom(...INVALID_NAMES),
      version: versionArb,
      platform: platformArb,
      hasCustomBase: boolean(),
      hasAssets: boolean(),
    }).filter((plan) => isInvalid(plan)),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    failed: true,
    expectedPhrase: expectedPhraseOf(plan.hasAssets),
  }),
  driver: (plan, observe) =>
    plannedIn(sectionForInvalidPlan(plan), plan.platform).pipe(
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

oracleProperty({
  id: "vpa-dependencies.plan-tools.values-of-every-platform",
  owns: ["src/install-tools/plan.ts#planTools"],
  law: {
    statement:
      "A tool with sha256 is planned with the value of this platform. It fails naming the tool and the platform when it has no value for this platform, and it fails naming the tool and every differing platform, wherever it runs, when assets and sha256 name different platforms. A tool without sha256 is planned with no value.",
    authority: AUTHORITY,
    limits: "Evaluated on one GitHub release with any set of platforms in assets and sha256.",
  },
  histories: {
    arbitrary: record({
      platform: platformArb,
      isListed: boolean(),
      isValued: boolean(),
      isAlike: boolean(),
      files: subarray([...PLATFORMS]),
      values: subarray([...PLATFORMS]),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({ planned: expectedOf(plan), named: complainsAbout(plan) }),
  driver: (plan, observe) =>
    plannedIn(sectionForValuedPlan(plan), plan.platform).pipe(
      Effect.tap((exit) =>
        Effect.sync(() => {
          const message = failureMessageOf(exit);
          observe("result", {
            planned: Exit.match(exit, { onSuccess: Fn.identity, onFailure: () => [] }),
            named: pipe(
              ["acme/demo", ...PLATFORMS],
              Arr.filter((name) => Str.includes(name)(message)),
            ),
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
      law: "planTools takes a value for every platform it installs on",
      expected,
    }),
});

oracleProperty({
  id: "vpa-dependencies.plan-tools.one-tool-per-binary",
  owns: ["src/install-tools/plan.ts#planTools"],
  law: {
    statement:
      "node_modules/.bin holds one file for each name, on Windows and macOS without regard to letter case, so planTools fails naming both tools when two tools of this platform link the same name, and plans both otherwise.",
    authority: AUTHORITY,
    limits: "Evaluated on two tools with two binaries each.",
  },
  histories: {
    arbitrary: record({
      first: claimedBinsArb,
      second: claimedBinsArb,
      isSecondHere: boolean(),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (claims) => {
    const failed = sharesName(claims);
    return { failed, namesFirst: failed, namesSecond: failed };
  },
  driver: (claims, observe) =>
    plannedIn(sectionForClaims(claims), "linux-x64").pipe(
      Effect.tap((exit) =>
        Effect.sync(() => {
          const message = failureMessageOf(exit);
          observe("result", {
            failed: Exit.isFailure(exit),
            namesFirst: Str.includes("acme/first")(message),
            namesSecond: Str.includes("acme/second")(message),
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
      law: "planTools gives each binary name to one tool",
      expected,
    }),
});
