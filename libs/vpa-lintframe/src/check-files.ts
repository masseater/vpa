import { filesAmong, givenFiles, listGitEntries } from "@r_masseater/vpa";
import type { mergeOutcomes, installAll, defineTool } from "@r_masseater/vpa";
import { Array as Arr, Effect, pipe } from "effect";

import { checkEachFile } from "./each-file.ts";
import { lintIn } from "./file-check.ts";
import type { FileCheck, ListedCheck } from "./file-check.ts";
import type { Planned } from "./group.ts";
import { inOrder } from "./order.ts";
import { placesOf } from "./places.ts";
import { isTargetOf, plannedAmong } from "./targets.ts";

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

/** @hime5 vpa-lintframe.check-files.repository-files */
interface RepositoryFiles {
  readonly listed: readonly string[];
  readonly asked: readonly string[];
}

const checkWithin = <Rule, Own>(
  check: ListedCheck<Rule, Own>,
  { listed, asked }: RepositoryFiles,
): Effect.Effect<readonly Finding[], ToolError, ToolServices> => {
  const isAsked = placesOf(asked);
  return Effect.map(lintIn(check)(plannedAmong(check)(listed)), ({ findings }) =>
    pipe(
      findings,
      Arr.filter(({ file }) => isAsked(file)),
    ),
  );
};

/** @internal */
export const checkFiles = <Rule, Own>(
  given: FileCheck<Rule, Own>,
): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* checkAll() {
    const { context } = given;
    const entries = yield* listGitEntries(context.root, []);
    const listed = yield* filesAmong(context.root, entries);
    const asked = yield* givenFiles({ context, listed, isTarget: isTargetOf(given) });
    const askedFiles = new Set(asked);
    const check = {
      ...given,
      listing: Effect.succeed(entries),
      isAsked: (file: string): boolean => askedFiles.has(file),
    };
    const planned = plannedAmong(check)(asked);
    yield* Effect.annotateCurrentSpan(`${context.key}.files`, Arr.length(planned));
    const findings = yield* Effect.suspend(() => {
      if (check.scope === "file") {
        return checkEachFile(check, planned);
      }
      if (Arr.isReadonlyArrayEmpty(context.arguments)) {
        return Effect.map(lintIn(check)(planned), (found) => found.findings);
      }
      return checkWithin(check, { listed, asked });
    });
    return {
      findings: inOrder(findings),
      files: Arr.length(planned),
      rules: distinctRules(planned),
      readsWholeRepository: check.scope === "repository",
    };
  });
