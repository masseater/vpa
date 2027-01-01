/** @hime5 vpa-presets.test.files.area */
export interface Area {
  readonly files: readonly string[];
  readonly excludeFiles: readonly string[];
}

/** @hime5 vpa-presets.test.files.workspace */
export const WORKSPACE = "libs/a/";

/** @hime5 vpa-presets.test.files.everywhere */
export const EVERYWHERE = "**";

/** @hime5 vpa-presets.test.compose.rule */
export type Rule = "one" | "other";

/** @hime5 vpa-presets.test.compose.entries */
export type Entries = Readonly<Record<Rule, string>>;

/** @hime5 vpa-presets.test.compose.wanted */
export interface Wanted {
  readonly everywhere: Entries;
  readonly inside: Entries;
  readonly files: string;
  readonly excluded: string;
}

/** @hime5 vpa-presets.test.compose.aimed */
export interface Aimed extends Wanted {
  readonly target: string;
  readonly isOpposite: boolean;
}

/** @hime5 vpa-presets.test.compose.preset-plan */
export interface PresetPlan {
  readonly part: Wanted;
  readonly made: Aimed;
}

/** @hime5 vpa-presets.test.compose.source-plan */
export interface SourcePlan {
  readonly isAlpha: boolean;
  readonly isBeta: boolean;
  readonly own: readonly Aimed[];
  readonly isLocal: boolean;
  readonly local: PresetPlan;
  readonly isDirect: boolean;
  readonly direct: Wanted;
}

/** @hime5 vpa-presets.test.compose.plan */
export interface Plan {
  readonly isStrict: boolean;
  readonly alpha: PresetPlan;
  readonly beta: PresetPlan;
  readonly gamma: PresetPlan;
  readonly root: SourcePlan;
  readonly workspace: SourcePlan;
}

/** @hime5 vpa-presets.test.compose.authority */
export const AUTHORITY = "libs/vpa-presets/skills/choose-presets/references/composition.md";

/** @hime5 vpa-presets.test.compose.limits */
export const LIMITS =
  "Two presets of the catalog, one of the distributor, a root and one workspace with a preset of its own and up to two exceptions each, two rules, one override with one exclusion for each place that speaks, and five globs on 18 files.";

/** @hime5 vpa-presets.test.compose.options */
export const OPTIONS = ["few", "many"];

/** @hime5 vpa-presets.test.compose.opposites */
export const OPPOSITES: Readonly<Record<string, string>> = {
  off: "error",
  warn: "error",
  error: "few",
  few: "many",
  many: "few",
};

/** @hime5 vpa-presets.test.compose.distributed */
export const DISTRIBUTED = "local/gamma";

/** @hime5 vpa-presets.test.compose.own */
export const OWN = "local/own";

/** @hime5 vpa-presets.test.compose.pasted-name */
export const PASTED = "local/pasted";

/** @hime5 vpa-presets.test.compose.config */
export const CONFIG = "vite.config.ts";

/** @hime5 vpa-presets.test.compose.every-preset */
export const EVERY_PRESET = "*";

/** @hime5 vpa-presets.test.compose.reading */
export interface Reading {
  readonly rule: Rule;
  readonly path: string;
  readonly value: string;
}

/** @hime5 vpa-presets.test.compose.scene */
export interface Scene {
  readonly plan: Plan;
  readonly claims: readonly string[];
  readonly path: string;
  readonly value: string;
}

/** @hime5 vpa-presets.test.compose.expected */
export interface Expected {
  readonly claims: readonly string[];
  readonly readings: readonly Reading[];
}

/** @hime5 vpa-presets.test.compose.tests */
export const TESTS = "**/*.test.ts";

/** @hime5 vpa-presets.test.compose.source */
export const SOURCE = "src/**";

/** @hime5 vpa-presets.test.compose.absent */
export const ABSENT = "absent";

/** @hime5 vpa-presets.test.compose.composed */
export const COMPOSED = "composed";

/** @hime5 vpa-presets.test.compose.rules */
export const RULES: readonly Rule[] = ["one", "other"];

/** @hime5 vpa-presets.test.compose.most-exceptions */
export const MOST_EXCEPTIONS = 2;

/** @hime5 vpa-presets.test.compose.silent-share */
export const SILENT_SHARE = 18;

/** @hime5 vpa-presets.test.compose.runs */
export const RUNS = 100;

/** @hime5 vpa-presets.test.compose.one */
export const ONE = 1;

/** @hime5 vpa-presets.test.compose.silent */
export const SILENT: Wanted = {
  everywhere: { one: ABSENT, other: ABSENT },
  inside: { one: ABSENT, other: ABSENT },
  files: EVERYWHERE,
  excluded: ABSENT,
};

/** @hime5 vpa-presets.test.compose.laws */
export const LAWS = {
  holds:
    "For every file and rule, the settings that come out hold what the presets ask for after their exceptions, and in its place what the repository may put there, both for a reader that takes the last entry as it is and for one that keeps options below a bare error. Otherwise the composition fails, and names with its sides each contradiction, each line that switches a rule off, each line that has to name the presets that ask, each line that lacks a reason and each line that changes nothing, and nothing else.",
  order:
    "The settings or the text of the error are the same, letter for letter, when the presets, the exceptions and the vite.config.ts files are given in reverse, and when each file is given twice.",
  followed:
    "Starting from any errors, someone who does what the first of them says about a line of the repository, again and again, ends with settings that hold every demand, or with errors that are about presets alone. Lines that have to be written elsewhere ask there for the same values and the same files. A line that is told to change nothing goes without changing the value of a file. No error is ever about a line that an earlier error said to write, except where this line contradicts another line of the repository or repeats one in the same place.",
};

/** @hime5 vpa-presets.test.compose.walk-limits */
export const WALK_LIMITS =
  "Two presets of the catalog, one of the distributor, a root and one workspace with a preset of its own and up to two exceptions each, two rules, one override with one exclusion for each place that speaks, and five globs on 18 files. At most 40 steps. Of the lines of the repository that contradict each other, one that an error said to write stays; without one, the first goes, with all that ask for the same.";
