import type { mergeOutcomes, installAll, defineTool } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, pipe } from "effect";
import type { FileSystem, Path } from "effect";

import manifest from "#package.json" with { type: "json" };

import { addonFiles } from "./addon/index.ts";
import { openCache, startDraft } from "./cache.ts";
import type { Cache } from "./cache.ts";
import type { FileCheck } from "./file-check.ts";
import { grouped } from "./group.ts";
import type { Planned } from "./group.ts";
import { keyedFiles, storeLearned } from "./keyed-files.ts";
import type { NativeRule } from "./native-rule.ts";
import { checkRemembering, isLeftToLint } from "./remember.ts";
import type { Target } from "./remember.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

const lintIn =
  <Rule, Own>({ context, lint, prepared }: FileCheck<Rule, Own>) =>
  (
    planned: readonly Planned<Rule | NativeRule>[],
  ): Effect.Effect<readonly Finding[], ToolError, ToolServices> =>
    Arr.match(grouped(planned), {
      onEmpty: () => Effect.succeed<readonly Finding[]>([]),
      onNonEmpty: (groups) => lint({ root: context.root, groups, settings: prepared.folded.own }),
    });

const cacheOf = <Rule, Own>({
  context,
  prepared,
}: FileCheck<Rule, Own>): Effect.Effect<
  Option.Option<Cache>,
  never,
  FileSystem.FileSystem | Path.Path
> => {
  if (context.linked === true) {
    return Effect.succeedNone;
  }
  return openCache({
    root: context.root,
    key: context.key,
    identity: [manifest.version, process.versions, prepared.folded.own],
    sources: [...context.configFiles, ...addonFiles(prepared.plugins)],
  });
};

const draftFor = (
  cache: Cache,
  files: readonly Target<unknown>[],
): ReturnType<typeof startDraft> => {
  if (pipe(files, Arr.some(isLeftToLint))) {
    return startDraft(cache);
  }
  return Effect.succeedNone;
};

const checkWith =
  <Rule, Own>(check: FileCheck<Rule, Own>, planned: readonly Planned<Rule | NativeRule>[]) =>
  (cache: Cache): Effect.Effect<readonly Finding[], ToolError, ToolServices> =>
    Effect.gen(function* remembering() {
      const files = yield* keyedFiles(cache, planned);
      const left = pipe(files, Arr.filter(isLeftToLint));
      yield* Effect.annotateCurrentSpan(
        `${check.context.key}.remembered`,
        Arr.length(files) - Arr.length(left),
      );
      const draft = yield* draftFor(cache, files);
      const { findings, learned } = yield* checkRemembering({
        targets: files,
        lint: lintIn(check),
      });
      yield* Option.match(draft, {
        onNone: () => Effect.void,
        onSome: (started) =>
          storeLearned({
            cache,
            draft: started,
            files,
            learned,
            keepsOthers: Arr.isReadonlyArrayNonEmpty(check.context.arguments),
          }),
      });
      return findings;
    }).pipe(Effect.scoped);

/** @internal */
export const checkEachFile = <Rule, Own>(
  check: FileCheck<Rule, Own>,
  planned: readonly Planned<Rule | NativeRule>[],
): Effect.Effect<readonly Finding[], ToolError, ToolServices> => {
  const active = pipe(
    planned,
    Arr.filter(({ rules }) => Arr.isReadonlyArrayNonEmpty(rules)),
  );
  const lintAll = (): ReturnType<ReturnType<typeof checkWith>> => lintIn(check)(active);
  const lintLeft = checkWith(check, active);
  return cacheOf(check).pipe(Effect.flatMap(Option.match({ onNone: lintAll, onSome: lintLeft })));
};
