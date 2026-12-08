import { Array as Arr, Effect, pipe } from "effect";

import type { SkillSelection } from "#/config/index.ts";
import { checksFailed } from "#/errors.ts";
import type { VpToolsError } from "#/errors.ts";

/**
 * A skill source's label and the skills chosen from it.
 * @internal
 */
export interface Selecting {
  readonly label: string;
  readonly skills: SkillSelection;
}

/**
 * Picks the chosen skills from those a source offers, failing when one asked for is not there.
 * @internal
 */
export const selectSkills =
  ({ label, skills }: Selecting) =>
  (available: readonly string[]): Effect.Effect<readonly string[], VpToolsError> => {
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
