import { listGitFiles } from "@r_masseater/vpa";
import type { mergeOutcomes, installAll, defineTool } from "@r_masseater/vpa";
import { Array as Arr, Effect, pipe } from "effect";

import { checkEachFile } from "./each-file.ts";
import type { FileCheck } from "./file-check.ts";
import { grouped } from "./group.ts";
import type { Planned } from "./group.ts";
import type { NativeRule } from "./native-rule.ts";
import { plannedAmong } from "./targets.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type Outcome = ReturnType<typeof mergeOutcomes>;

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

const distinctRules = (planned: readonly Planned<unknown>[]): number => {
  const lists = new Set(
    pipe(
      planned,
      Arr.map(({ rules }) => rules),
    ),
  );
  return pipe(
    Arr.fromIterable(lists),
    Arr.flatten,
    Arr.map(({ id }) => id),
    Arr.dedupe,
    Arr.length,
  );
};

const checkTogether = <Rule, Own>(
  check: FileCheck<Rule, Own>,
  planned: readonly Planned<Rule | NativeRule>[],
): Effect.Effect<readonly Finding[], ToolError, ToolServices> =>
  Arr.match(grouped(planned), {
    onEmpty: () => Effect.succeed<readonly Finding[]>([]),
    onNonEmpty: (groups) =>
      check.lint({ root: check.context.root, groups, settings: check.prepared.folded.own }),
  });

const checkWithin = <Rule, Own>(
  check: FileCheck<Rule, Own>,
  asked: readonly string[],
): Effect.Effect<readonly Finding[], ToolError, ToolServices> => {
  const places = new Set(asked);
  return listGitFiles(check.context.root, []).pipe(
    Effect.flatMap((listed) => checkTogether(check, plannedAmong(check)(listed))),
    Effect.map(Arr.filter(({ file }) => places.has(file))),
  );
};

/** @internal */
export const checkFiles = <Rule, Own>(
  check: FileCheck<Rule, Own>,
): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* checkAll() {
    const { root, key, arguments: given } = check.context;
    const listed = yield* listGitFiles(root, given);
    const planned = plannedAmong(check)(listed);
    yield* Effect.annotateCurrentSpan(`${key}.files`, Arr.length(planned));
    const findings = yield* Effect.suspend(() => {
      if (check.scope === "file") {
        return checkEachFile(check, planned);
      }
      if (Arr.isReadonlyArrayEmpty(given) || Arr.isReadonlyArrayEmpty(planned)) {
        return checkTogether(check, planned);
      }
      return checkWithin(check, listed);
    });
    return { findings, files: Arr.length(planned), rules: distinctRules(planned) };
  });
