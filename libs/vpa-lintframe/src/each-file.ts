import type { mergeOutcomes, installAll, defineTool } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { startDraft } from "./cache.ts";
import type { Cache, Files } from "./cache.ts";
import { digesting } from "./digest.ts";
import { lintIn } from "./file-check.ts";
import type { ListedCheck } from "./file-check.ts";
import type { Planned } from "./group.ts";
import { keyedFiles, storeLearned } from "./keyed-files.ts";
import { knownBefore } from "./known.ts";
import type { Known } from "./known.ts";
import type { NativeRule } from "./native-rule.ts";
import { checkRemembering, isLeftToLint } from "./remember.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

const draftFor = (cache: Cache, left: readonly unknown[]): ReturnType<typeof startDraft> => {
  if (Arr.isReadonlyArrayEmpty(left)) {
    return Effect.succeedNone;
  }
  return startDraft(cache);
};

const checkWith =
  <Rule, Own>(check: ListedCheck<Rule, Own>, planned: readonly Planned<Rule | NativeRule>[]) =>
  (known: Known): Effect.Effect<readonly Finding[], ToolError, Files | ToolServices> =>
    Effect.gen(function* remembering() {
      const keyed = yield* keyedFiles(known, planned);
      const left = pipe(keyed.files, Arr.filter(isLeftToLint));
      yield* Effect.annotateCurrentSpan(
        `${check.context.key}.remembered`,
        Arr.length(keyed.files) - Arr.length(left),
      );
      const draft = yield* draftFor(known.cache, left);
      const { findings, learned } = yield* checkRemembering({
        targets: keyed.files,
        lint: lintIn(check),
      });
      yield* Option.match(draft, {
        onNone: () => Effect.void,
        onSome: (started) =>
          storeLearned({
            ...known,
            draft: started,
            keyed,
            learned,
            keepsOthers: Arr.isReadonlyArrayNonEmpty(check.context.arguments),
          }),
      });
      return findings;
    }).pipe(Effect.scoped);

/** @internal */
export const checkEachFile = <Rule, Own>(
  check: ListedCheck<Rule, Own>,
  planned: readonly Planned<Rule | NativeRule>[],
): Effect.Effect<readonly Finding[], ToolError, ToolServices> => {
  const active = pipe(
    planned,
    Arr.filter(({ rules }) => Arr.isReadonlyArrayNonEmpty(rules)),
  );
  const lintAll = (): ReturnType<ReturnType<typeof checkWith>> => lintIn(check)(active);
  const lintLeft = checkWith(check, active);
  return knownBefore(check).pipe(
    Effect.flatMap(Option.match({ onNone: lintAll, onSome: lintLeft })),
    digesting,
  );
};
