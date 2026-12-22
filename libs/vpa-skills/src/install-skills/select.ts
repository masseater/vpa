import { checksFailed } from "@r_masseater/vpa";
import { Array as Arr, Effect, pipe } from "effect";

import type { SkillSelection } from "#/settings.ts";

type VpaError = ReturnType<typeof checksFailed>;

/**
 * @hime5 vpa-skills.select.selecting
 * @internal
 */
export interface Selecting {
  readonly label: string;
  readonly skills: SkillSelection;
}

/** @internal */
export const selectSkills =
  ({ label, skills }: Selecting) =>
  (available: readonly string[]): Effect.Effect<readonly string[], VpaError> => {
    if (skills === "all") {
      return Effect.succeed(available);
    }
    const missing = pipe(
      skills,
      Arr.filter((name) => !Arr.contains(available, name)),
    );
    if (Arr.isReadonlyArrayNonEmpty(missing)) {
      return Effect.fail(
        checksFailed(
          `${label} has no skill named ${Arr.join(missing, ", ")}. It has: ${Arr.join(available, ", ")}`,
        ),
      );
    }
    return Effect.succeed(skills);
  };
