import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { constantFrom, record } from "fast-check";

import { sharesReleaseLine } from "./release-line.ts";

/** @hime5 vpa-lintframe.test.release-line.numbers */
const NUMBERS = ["0", "1", "10", "15"];

/** @hime5 vpa-lintframe.test.release-line.runs */
const RUNS = 300;

/** @hime5 vpa-lintframe.test.release-line.seed */
const SEED = 1;

/** @hime5 vpa-lintframe.test.release-line.release */
interface Release {
  readonly major: string;
  readonly minor: string;
  readonly patch: string;
}

/** @hime5 vpa-lintframe.test.release-line.addon-pair */
interface AddonPair {
  readonly installed: Release;
  readonly built: Release;
}

/** @hime5 vpa-lintframe.test.release-line.release-arb */
const releaseArb = record({
  major: constantFrom(...NUMBERS),
  minor: constantFrom(...NUMBERS),
  patch: constantFrom(...NUMBERS),
});

const versionOf = ({ major, minor, patch }: Release): string => `${major}.${minor}.${patch}`;

/** @hime5 vpa-lintframe.test.release-line.current */
const CURRENT: Release = { major: "0", minor: "15", patch: "10" };

oracleProperty({
  id: "vpa-lintframe.addon.release-line",
  owns: ["src/addon/release-line.ts#sharesReleaseLine"],
  law: {
    statement:
      "An addon fits the installed package exactly when both have the same major and the same minor, whichever of them has the higher last number.",
    authority: "libs/vpa-lintframe/AGENTS.md, the paragraph on addons of the installed minor",
    limits: "Versions of three numbers without a prerelease tag.",
  },
  histories: {
    arbitrary: record({ installed: releaseArb, built: releaseArb }),
    runs: RUNS,
    fixedSeeds: [SEED],
    states: ["other patch", "other minor", "other major"],
    constructed: [
      {
        name: "an addon of an older patch",
        enters: ["other patch"],
        build: (): AddonPair => ({ installed: CURRENT, built: { ...CURRENT, patch: "0" } }),
      },
      {
        name: "an addon of a newer patch",
        enters: ["other patch"],
        build: (): AddonPair => ({ installed: CURRENT, built: { ...CURRENT, patch: "15" } }),
      },
      {
        name: "an addon of another minor",
        enters: ["other minor"],
        build: (): AddonPair => ({ installed: CURRENT, built: { ...CURRENT, minor: "1" } }),
      },
      {
        name: "an addon of another major",
        enters: ["other major"],
        build: (): AddonPair => ({ installed: CURRENT, built: { ...CURRENT, major: "1" } }),
      },
    ],
  },
  reached: ({ installed, built }: AddonPair): readonly string[] => {
    if (installed.major !== built.major) {
      return ["other major"];
    }
    if (installed.minor !== built.minor) {
      return ["other minor"];
    }
    if (installed.patch === built.patch) {
      return [];
    }
    return ["other patch"];
  },
  model: ({ installed, built }: AddonPair): unknown =>
    installed.major === built.major && installed.minor === built.minor,
  driver: ({ installed, built }: AddonPair, observe) => {
    observe("fits", sharesReleaseLine(versionOf(installed))(versionOf(built)));
  },
  check: (_pair, observations, expected) =>
    differs("fits", "an addon fits by major and minor alone", observations, [
      { checkpoint: "fits", value: expected },
    ]) ?? pass,
});
