import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, Result, Schema, String as Str, pipe } from "effect";
import { constantFrom } from "fast-check";

import { SettingsSchema } from "./settings.ts";

/** @hime5 vpa-skills.test.settings.runs */
const RUNS = 200;

/** @hime5 vpa-skills.test.settings.seed */
const SEED = 1;

/** @hime5 vpa-skills.test.settings.commit-length */
const COMMIT_LENGTH = 40;

/** @hime5 vpa-skills.test.settings.accepted */
const ACCEPTED: readonly unknown[] = [
  {},
  { "owner/repo": { commit: Str.repeat(COMMIT_LENGTH)("a"), skills: "all" } },
  { "o-w/.github": { commit: Str.repeat(COMMIT_LENGTH)("0"), root: "skills", skills: ["a"] } },
  { "o/r.js": { commit: Str.repeat(COMMIT_LENGTH)("9"), root: ["a", "b"], skills: ["a-b", "c1"] } },
  { "./docs": { skills: "all" } },
  { "./docs/.skills/a.b": { skills: ["release-notes"] } },
];

/** @hime5 vpa-skills.test.settings.refused */
const REFUSED: readonly unknown[] = [
  { owner: { skills: "all" } },
  { "owner/repo/skills": { skills: "all" } },
  { "/docs/skills": { skills: "all" } },
  { "./": { skills: "all" } },
  { "./docs/": { skills: "all" } },
  { "./docs//skills": { skills: "all" } },
  { "./../docs": { skills: "all" } },
  { "./docs/../../other": { skills: "all" } },
  { "./docs/..": { skills: "all" } },
  { "./docs/./skills": { skills: "all" } },
  { "../docs": { skills: "all" } },
  { "./docs": {} },
  { "./docs": { skills: [] } },
  { "./docs": { skills: "one" } },
  { "./docs": { skills: ["../docs"] } },
  { "./docs": { skills: ["Upper"] } },
  { "./docs": { skills: ["a--b"] } },
  { "owner/repo": { commit: "main", skills: "all" } },
  { "owner/repo": { commit: Str.repeat(COMMIT_LENGTH)("A"), skills: "all" } },
  { "owner/repo": { commit: `${Str.repeat(COMMIT_LENGTH)("a")}a`, skills: "all" } },
  { "owner/repo": { commit: Str.repeat(COMMIT_LENGTH)("a"), root: [], skills: "all" } },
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
      "The settings name a GitHub repository with a full commit, or a folder inside of the repository by a path without a step upwards, and for each of them all skills or a list of names.",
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
