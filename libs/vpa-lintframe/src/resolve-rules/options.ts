import { checksFailed } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  Option,
  Predicate,
  Record as Rec,
  Result,
  SchemaParser,
  pipe,
} from "effect";

import { isNativeRule, nativeMisfits } from "#/addon/index.ts";
import type { NativeRule } from "#/addon/index.ts";
import type { Misfit } from "#/misfit/index.ts";
import { STRICTLY, everyName, lineOf, misfitsOf, placed } from "#/misfit/index.ts";
import type { Layer, RuleMeta, RuleOptions, WrittenOptions } from "#/settings/index.ts";
import { notJsonIn, writtenOptions } from "#/settings/index.ts";
import type { ToolError } from "#/tool-types.ts";

/** @hime5 vpa-lintframe.options.reading */
type Reading = Result.Result<RuleOptions, readonly Misfit[]>;

/** @hime5 vpa-lintframe.options.answer */
interface Answer {
  readonly written: WrittenOptions;
  readonly reading: Reading;
}

/**
 * @hime5 vpa-lintframe.options.options-of
 * @internal
 */
export type OptionsOf = (id: string, written: RuleOptions) => RuleOptions;

const readWith =
  (options: RuleOptions) =>
  (misfits: readonly Misfit[]): Reading => {
    if (Arr.isReadonlyArrayNonEmpty(misfits)) {
      return Result.fail(misfits);
    }
    return Result.succeed(options);
  };

const decoded = (declared: RuleMeta["options"], options: RuleOptions): Effect.Effect<Reading> => {
  if (Predicate.isUndefined(declared) || Rec.isEmptyRecord(declared.fields)) {
    return Effect.succeed(readWith(options)(everyName(options)));
  }
  return SchemaParser.decodeEffect(declared)(options, STRICTLY).pipe(
    Effect.mapError(misfitsOf),
    Effect.result,
  );
};

const readBy = (
  rule: RuleMeta | NativeRule,
  options: RuleOptions,
): Effect.Effect<Reading, ToolError> => {
  const strangers = notJsonIn([])(options);
  if (Arr.isReadonlyArrayNonEmpty(strangers)) {
    return Effect.succeed(Result.fail(strangers));
  }
  if (isNativeRule(rule)) {
    return Effect.map(nativeMisfits(rule, options), readWith(options));
  }
  return decoded(rule.options, options);
};

const answered = (
  ruleIn: (id: string) => Option.Option<RuleMeta | NativeRule>,
): ((written: WrittenOptions) => Effect.Effect<Answer, ToolError>) =>
  Effect.fn(function* answer(written: WrittenOptions): Effect.fn.Return<Answer, ToolError> {
    const rule = yield* Effect.fromOption(ruleIn(written.id)).pipe(Effect.orDie);
    const reading = yield* readBy(rule, written.options);
    return { written, reading };
  });

const misfitLines = ({ written, reading }: Answer): readonly string[] =>
  Result.match(reading, {
    onFailure: (misfits) => pipe(misfits, Arr.map(placed(written.at)), Arr.map(lineOf)),
    onSuccess: () => [],
  });

const readingsIn = (answers: readonly Answer[]): OptionsOf => {
  const byId = Map.groupBy(answers, ({ written }) => written.id);
  return (id, options) =>
    pipe(
      Option.fromUndefinedOr(byId.get(id)),
      Option.flatMap(Arr.findFirst(({ written }) => written.options === options)),
      Option.flatMap(({ reading }) => Result.getSuccess(reading)),
      Option.getOrThrow,
    );
};

/** @internal */
export const optionsRead: <Rule, Own>(
  layers: readonly Layer<Rule, Own>[],
  ruleIn: (id: string) => Option.Option<RuleMeta | NativeRule>,
) => Effect.Effect<OptionsOf, ToolError> = Effect.fn(function* optionsRead<Rule, Own>(
  layers: readonly Layer<Rule, Own>[],
  ruleIn: (id: string) => Option.Option<RuleMeta | NativeRule>,
): Effect.fn.Return<OptionsOf, ToolError> {
  const answers = yield* Effect.forEach(writtenOptions(layers), answered(ruleIn), {
    concurrency: 1,
  });
  const misfits = pipe(answers, Arr.flatMap(misfitLines));
  if (Arr.isReadonlyArrayNonEmpty(misfits)) {
    return yield* checksFailed("ルールに渡したオプションが、ルールの受け取る形に合わない", misfits);
  }
  return readingsIn(answers);
});
