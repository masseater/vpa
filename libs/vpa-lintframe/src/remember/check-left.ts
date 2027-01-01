import { Array as Arr, Effect, Option, pipe } from "effect";

import type { NativeRule } from "#/addon/index.ts";
import { lintIn } from "#/lint-file/index.ts";
import type { ListedCheck } from "#/lint-file/index.ts";
import type { Planned } from "#/select-targets/index.ts";
import type { Finding, ToolError, ToolServices } from "#/tool-types.ts";

import { startDraft } from "./cache.ts";
import type { Cache } from "./cache.ts";
import { keyedFiles } from "./keyed-files.ts";
import type { Known } from "./known.ts";
import { checkRemembering, isLeftToLint } from "./remember.ts";
import { storeLearned } from "./store-learned.ts";

type FileServices = Effect.Services<ReturnType<typeof keyedFiles>>;

const draftFor = (cache: Cache, left: readonly unknown[]): ReturnType<typeof startDraft> => {
  if (Arr.isReadonlyArrayEmpty(left)) {
    return Effect.succeedNone;
  }
  return startDraft(cache);
};

/** @internal */
export const checkLeft =
  <Rule, Own>(check: ListedCheck<Rule, Own>, planned: readonly Planned<Rule | NativeRule>[]) =>
  (known: Known): Effect.Effect<readonly Finding[], ToolError, FileServices | ToolServices> =>
    Effect.gen(function* checking() {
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
