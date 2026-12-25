import { isInside, isWithin } from "@r_masseater/quinvaro";
import { Array as Arr, Option, Record as Rec, Result, pipe } from "effect";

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
  readonly root: string;
  readonly skills: readonly string[];
}

/** @hime5 vpa-skills.select.single */
const SINGLE = 1;

const offeredIn = (root: string, folders: readonly SkillFolder[]): readonly SkillFolder[] => {
  const isUnderRoot = isWithin(root);
  const under = pipe(
    folders,
    Arr.filter(({ directory }) => isUnderRoot(directory)),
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
      Rec.filter((group) => group.length > SINGLE),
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
  ({ label, root, skills }: Wanted) =>
  (folders: readonly SkillFolder[]): Result.Result<readonly FoundSkill[], string> => {
    const offered = offeredIn(root, folders);
    if (Arr.isReadonlyArrayEmpty(offered)) {
      return Result.fail(`${label} has no skill`);
    }
    return pipe(offered, chosen(label, skills), Result.flatMap(eachOnce(label)));
  };
