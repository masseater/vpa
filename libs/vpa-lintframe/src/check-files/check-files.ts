import { givenFiles } from "@r_masseater/vpa";
import { Array as Arr, Effect, pipe } from "effect";

import { checkEachFile } from "#/check-files/remember/index.ts";
import { lintIn } from "#/lint-file/index.ts";
import type { FileCheck, ListedCheck } from "#/lint-file/index.ts";
import type { Planned } from "#/select-targets/index.ts";
import { isTargetOf, plannedAmong } from "#/select-targets/index.ts";
import type { Finding, Outcome, ToolError, ToolServices } from "#/tool-types.ts";

import { inOrder } from "./order.ts";
import { placesOf } from "./places.ts";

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
export const checkFiles: <Rule, Own>(
  given: FileCheck<Rule, Own>,
) => Effect.Effect<Outcome, ToolError, ToolServices> = Effect.fn(function* checkFiles<Rule, Own>(
  given: FileCheck<Rule, Own>,
): Effect.fn.Return<Outcome, ToolError, ToolServices> {
  const { context } = given;
  const listed = yield* given.all.files;
  const asked = yield* givenFiles({ context, listed, isTarget: isTargetOf(given) });
  const askedFiles = new Set(asked);
  const check = {
    ...given,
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
