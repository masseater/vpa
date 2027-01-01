import { checksFailed } from "@r_masseater/vpa";
import type { installAll } from "@r_masseater/vpa";
import { Cause, Effect, Option, pipe } from "effect";

type ToolError = Effect.Error<typeof installAll>;

/** @hime5 vpa-lintframe.running-rule.rule-place */
export interface RulePlace {
  readonly id: string;
  readonly file?: string | undefined;
}

const failedAt = ({ id, file }: RulePlace): string =>
  pipe(
    Option.fromUndefinedOr(file),
    Option.match({
      onNone: () => `${id} が失敗した`,
      onSome: (path) => `${id} が ${path} で失敗した`,
    }),
  );

/** @internal */
export const ruleFailed =
  (place: RulePlace, details: readonly string[] = []) =>
  (reason: unknown): ToolError =>
    checksFailed(`${failedAt(place)}: ${String(reason)}`, details);

/** @stability experimental */
export const runningRule =
  (place: RulePlace) =>
  <Found, Failure, Services>(
    rule: Effect.Effect<Found, Failure, Services>,
  ): Effect.Effect<Found, ToolError, Services> =>
    rule.pipe(
      Effect.catchCause((cause) => cause.pipe(Cause.squash, ruleFailed(place), Effect.fail)),
    );
