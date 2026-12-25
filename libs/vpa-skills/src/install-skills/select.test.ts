import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, Option, Record as Rec, Result, String as Str, pipe } from "effect";
import { constantFrom, record, shuffledSubarray } from "fast-check";

import { selectSkills } from "./select.ts";
import type { FoundSkill } from "./select.ts";

/** @hime5 vpa-skills.test.select.runs */
const RUNS = 500;

/** @hime5 vpa-skills.test.select.seed */
const SEED = 1;

/** @hime5 vpa-skills.test.select.label */
const LABEL = "owner/skills@abcdef0";

/** @hime5 vpa-skills.test.select.directories */
const DIRECTORIES = ["", "a", "a/b", "a/b/c", "ab", "b", "b/a", "c"];

/** @hime5 vpa-skills.test.select.roots */
const ROOTS = ["", ".", "a", "a/", "a/b", "b", "missing"];

/** @hime5 vpa-skills.test.select.unnamed */
const UNNAMED = "";

/** @hime5 vpa-skills.test.select.names */
const NAMES = ["alpha", "beta"];

/** @hime5 vpa-skills.test.select.single */
const SINGLE = 1;

/** @hime5 vpa-skills.test.select.plan */
interface Plan {
  readonly folders: readonly FoundSkill[];
  readonly root: string;
  readonly skills: readonly string[];
}

/** @hime5 vpa-skills.test.select.every-folder */
const EVERY_FOLDER: readonly FoundSkill[] = pipe(
  DIRECTORIES,
  Arr.flatMap((directory) =>
    pipe(
      [...NAMES, UNNAMED],
      Arr.map((name) => ({ directory, name })),
    ),
  ),
);

/** @hime5 vpa-skills.test.select.some-folders */
const someFolders = shuffledSubarray([...EVERY_FOLDER], { maxLength: DIRECTORIES.length }).map(
  Arr.dedupeWith((one, other) => one.directory === other.directory),
);

/** @hime5 vpa-skills.test.select.some-names */
const someNames = shuffledSubarray([...NAMES, "missing"], { minLength: SINGLE });

const stepsOf = (path: string): readonly string[] =>
  pipe(
    Str.split("/")(path),
    Arr.filter((step) => !Arr.contains(["", "."], step)),
  );

const isAtOrUnder =
  (outer: string) =>
  (inner: string): boolean => {
    const steps = stepsOf(outer);
    return Arr.join(steps, "/") === Arr.join(Arr.take(stepsOf(inner), steps.length), "/");
  };

const listed = (texts: readonly string[]): string => Arr.join(texts, ", ");

const offeredBy = ({ folders, root }: Plan): readonly FoundSkill[] => {
  const under = pipe(
    folders,
    Arr.filter(({ directory }) => isAtOrUnder(root)(directory)),
  );
  return pipe(
    under,
    Arr.filter(
      (folder) =>
        !pipe(
          under,
          Arr.some((other) => other !== folder && isAtOrUnder(other.directory)(folder.directory)),
        ),
    ),
  );
};

const textOf = (taken: readonly FoundSkill[]): string =>
  pipe(
    taken,
    Arr.map(({ directory, name }) => `${name} at ${directory}`),
    listed,
  );

const wholeOf = (taken: readonly FoundSkill[]): string => {
  const repeated = pipe(
    taken,
    Arr.groupBy(({ name }) => name),
    Rec.toEntries,
    Arr.filter(([, group]) => group.length > SINGLE),
    Arr.map(([name, group]) => {
      const directories = pipe(
        group,
        Arr.map(({ directory }) => directory),
      );
      return `${name} (${listed(directories)})`;
    }),
  );
  if (Arr.isReadonlyArrayNonEmpty(repeated)) {
    return `${LABEL} declares ${listed(repeated)} in more than one folder; choose one with "root"`;
  }
  return textOf(taken);
};

const those = (offered: readonly FoundSkill[], names: readonly string[]): string => {
  const available = pipe(
    offered,
    Arr.map(({ name }) => name),
    Arr.filter(Str.isNonEmpty),
    Arr.dedupe,
  );
  const missing = pipe(names, Arr.difference(available));
  if (Arr.isReadonlyArrayNonEmpty(missing)) {
    return `${LABEL} has no skill named ${listed(missing)}. It has: ${listed(available)}`;
  }
  return pipe(
    offered,
    Arr.filter(({ name }) => Arr.contains(names, name)),
    wholeOf,
  );
};

const expectedOf = (plan: Plan): string => {
  const offered = offeredBy(plan);
  if (Arr.isReadonlyArrayEmpty(offered)) {
    return `${LABEL} has no skill`;
  }
  return those(offered, plan.skills);
};

const selectedBy = ({ folders, root, skills }: Plan): string => {
  const read = pipe(
    folders,
    Arr.map(({ directory, name }) => ({
      directory,
      name: Option.liftPredicate(name, Str.isNonEmpty),
    })),
  );
  return Result.try(() =>
    pipe(
      read,
      selectSkills({ label: LABEL, root, skills }),
      Result.match({ onFailure: String, onSuccess: textOf }),
    ),
  ).pipe(Result.getOrElse(String));
};

oracleProperty({
  id: "vpa-skills.select.takes-what-is-asked",
  owns: ["src/install-skills/select.ts#selectSkills"],
  law: {
    statement:
      "Under the root the outermost folders with a SKILL.md are offered. The offered skills with the asked names are taken. The selection fails when nothing is offered, when an asked name is missing, saying which there are, and when two of the taken skills have one name, saying where they are.",
    authority: "libs/vpa-skills/skills/install-agent-skills/SKILL.md, section A GitHub source",
    limits: "Evaluated on subsets of eight folders, seven roots and three names.",
  },
  histories: {
    arbitrary: record({ folders: someFolders, root: constantFrom(...ROOTS), skills: someNames }),
    runs: RUNS,
    fixedSeeds: [SEED],
  },
  model: expectedOf,
  driver: (plan, observe) => {
    observe("selected", selectedBy(plan));
  },
  check: (_plan, observations, expected) =>
    differs("selected", "the asked skills are selected", observations, [
      { checkpoint: "selected", value: expected },
    ]) ?? pass,
});
