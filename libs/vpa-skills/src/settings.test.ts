import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, Result, Schema, String as Str, pipe } from "effect";
import { constantFrom } from "fast-check";

import { SettingsSchema } from "./settings.ts";

/** @hime5 vpa-skills.test.settings.runs */
const RUNS = 500;

/** @hime5 vpa-skills.test.settings.seed */
const SEED = 1;

/** @hime5 vpa-skills.test.settings.commit-length */
const COMMIT_LENGTH = 40;

const commitOf = (digit: string): string => Str.repeat(COMMIT_LENGTH)(digit);

/** @hime5 vpa-skills.test.settings.commit */
const COMMIT = commitOf("a");

const pinned = (choice: Readonly<Record<string, unknown>>): unknown => ({
  "owner/repo": { commit: COMMIT, skills: ["one"], ...choice },
});

const keyed = (key: string): unknown => ({ [key]: { commit: COMMIT, skills: ["one"] } });

/** @hime5 vpa-skills.test.settings.accepted */
const ACCEPTED: readonly unknown[] = [
  {},
  pinned({}),
  pinned({ commit: commitOf("0"), root: "skills" }),
  pinned({ commit: commitOf("9"), root: ".claude/skills", skills: ["a-b", "c1"] }),
  pinned({ root: "plugins/x.y/skills/" }),
  keyed("o-w/.github"),
  keyed("o/r.js"),
];

/** @hime5 vpa-skills.test.settings.refused */
const REFUSED: readonly unknown[] = [
  keyed("owner"),
  keyed("owner/repo/skills"),
  keyed("owner/repo skills"),
  keyed("./docs"),
  keyed("./docs/skills"),
  keyed("../docs"),
  keyed("/docs"),
  { "owner/repo": { skills: ["one"] } },
  { "owner/repo": { commit: COMMIT } },
  pinned({ branch: "main" }),
  pinned({ commit: "main" }),
  pinned({ commit: commitOf("A") }),
  pinned({ commit: `${COMMIT}a` }),
  pinned({ root: "" }),
  pinned({ root: "." }),
  pinned({ root: "./skills" }),
  pinned({ root: ".." }),
  pinned({ root: "../skills" }),
  pinned({ root: "/skills" }),
  pinned({ root: ["skills"] }),
  pinned({ skills: "all" }),
  pinned({ skills: "one" }),
  pinned({ skills: [] }),
  pinned({ skills: ["../docs"] }),
  pinned({ skills: ["Upper"] }),
  pinned({ skills: ["a--b"] }),
];

const isDecoded = (settings: unknown): unknown =>
  Result.try(() =>
    pipe(
      settings,
      Schema.decodeUnknownResult(SettingsSchema, { onExcessProperty: "error" }),
      Result.isSuccess,
    ),
  ).pipe(Result.getOrElse(String));

oracleProperty({
  id: "vpa-skills.settings.keys-and-values",
  owns: ["src/settings.ts#SettingsSchema"],
  law: {
    statement:
      "The settings name a GitHub repository with a full commit, at most one folder of it, written from its top, and a list of at least one name of a skill.",
    authority: "libs/vpa-skills/skills/install-agent-skills/SKILL.md, section Core Patterns",
    limits: "Evaluated on the settings of the two lists.",
  },
  histories: {
    arbitrary: constantFrom(...ACCEPTED, ...REFUSED),
    runs: RUNS,
    fixedSeeds: [SEED],
  },
  model: (settings): unknown => Arr.contains(ACCEPTED, settings),
  driver: (settings, observe) => {
    observe("accepted", isDecoded(settings));
  },
  check: (_settings, observations, expected) =>
    differs("accepted", "the settings are accepted or refused", observations, [
      { checkpoint: "accepted", value: expected },
    ]) ?? pass,
});
