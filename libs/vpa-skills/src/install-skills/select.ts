import { SKILL_FILE } from "@r_masseater/glossary";
import { isInside, isWithin, join } from "@r_masseater/quinvaro";
import { Array as Arr, Option, Record as Rec, Result, pipe } from "effect";

import type { SkillSelection } from "#/settings.ts";

/**
 * @hime5 vpa-skills.select.skill-folder
 * @internal
 */
export interface SkillFolder {
  readonly directory: string;
  readonly name: Option.Option<string>;
}

/**
 * @hime5 vpa-skills.select.found-skill
 * @internal
 */
export interface FoundSkill {
  readonly directory: string;
  readonly name: string;
}

/**
 * @hime5 vpa-skills.select.wanted
 * @internal
 */
export interface Wanted {
  readonly label: string;
  readonly roots: readonly string[];
  readonly skills: SkillSelection;
}

/** @hime5 vpa-skills.select.unshared-count */
const UNSHARED_COUNT = 1;

const offeredIn = (
  roots: readonly string[],
  folders: readonly SkillFolder[],
): readonly SkillFolder[] => {
  const under = pipe(
    folders,
    Arr.filter(({ directory }) =>
      pipe(
        roots,
        Arr.some((root) => isWithin(root)(directory)),
      ),
    ),
  );
  return pipe(
    under,
    Arr.filter(
      ({ directory }) =>
        !pipe(
          under,
          Arr.some((other) => isInside(other.directory)(directory)),
        ),
    ),
  );
};

const listed = (texts: readonly string[]): string => Arr.join(texts, ", ");

const named = (folders: readonly SkillFolder[]): readonly FoundSkill[] =>
  pipe(
    folders,
    Arr.flatMap(({ directory, name }) =>
      pipe(
        name,
        Option.map((found): FoundSkill => ({ directory, name: found })),
        Option.toArray,
      ),
    ),
  );

const everyName =
  (label: string) =>
  (folders: readonly SkillFolder[]): Result.Result<readonly FoundSkill[], string> => {
    const unnamed = pipe(
      folders,
      Arr.filter(({ name }) => Option.isNone(name)),
      Arr.map(({ directory }) => join(directory)(SKILL_FILE)),
    );
    return Arr.match(unnamed, {
      onEmpty: () => pipe(folders, named, Result.succeed),
      onNonEmpty: (files) =>
        Result.fail(
          `${label}: the frontmatter of ${listed(files)} has no name of lower-case letters, digits and single hyphens, so "all" cannot link it; list the names to take`,
        ),
    });
  };

const namesOf = (found: readonly FoundSkill[]): readonly string[] =>
  pipe(
    found,
    Arr.map(({ name }) => name),
  );

const chosen =
  (label: string, names: readonly string[]) =>
  (folders: readonly SkillFolder[]): Result.Result<readonly FoundSkill[], string> => {
    const found = named(folders);
    const missing = Arr.difference(names, namesOf(found));
    if (Arr.isReadonlyArrayNonEmpty(missing)) {
      const available = pipe(namesOf(found), Arr.dedupe, listed);
      return Result.fail(`${label} has no skill named ${listed(missing)}. It has: ${available}`);
    }
    return Result.succeed(
      pipe(
        found,
        Arr.filter(({ name }) => Arr.contains(names, name)),
      ),
    );
  };

const eachOnce =
  (label: string) =>
  (found: readonly FoundSkill[]): Result.Result<readonly FoundSkill[], string> => {
    const repeated = pipe(
      found,
      Arr.groupBy(({ name }) => name),
      Rec.filter((group) => group.length > UNSHARED_COUNT),
      Rec.toEntries,
      Arr.map(([name, group]) => {
        const directories = pipe(
          group,
          Arr.map(({ directory }) => directory),
        );
        return `${name} (${listed(directories)})`;
      }),
    );
    return Arr.match(repeated, {
      onEmpty: () => Result.succeed(found),
      onNonEmpty: (names) =>
        Result.fail(
          `${label} declares ${listed(names)} in more than one folder; choose one with "root"`,
        ),
    });
  };

/** @internal */
export const selectSkills =
  ({ label, roots, skills }: Wanted) =>
  (folders: readonly SkillFolder[]): Result.Result<readonly FoundSkill[], string> => {
    const offered = offeredIn(roots, folders);
    if (Arr.isReadonlyArrayEmpty(offered)) {
      return Result.fail(`${label} has no skill`);
    }
    if (skills === "all") {
      return pipe(offered, everyName(label), Result.flatMap(eachOnce(label)));
    }
    return pipe(offered, chosen(label, skills), Result.flatMap(eachOnce(label)));
  };
