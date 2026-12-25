import { filesAmong, listGitEntries } from "@r_masseater/vpa";
import type { mergeOutcomes, installAll, defineTool } from "@r_masseater/vpa";
import { Array as Arr, Effect, pipe } from "effect";

import { checkEachFile } from "./each-file.ts";
import { lintIn } from "./file-check.ts";
import type { FileCheck, ListedCheck, Listing } from "./file-check.ts";
import type { Planned } from "./group.ts";
import { inOrder } from "./order.ts";
import { placesOf } from "./places.ts";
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

const listingFor = (
  root: string,
  pathspecs: readonly string[],
  listed: Effect.Success<Listing>,
): Effect.Effect<Listing> => {
  if (Arr.isReadonlyArrayEmpty(pathspecs)) {
    return Effect.succeed(Effect.succeed(listed));
  }
  return Effect.cached(listGitEntries(root, []));
};

const checkWithin = <Rule, Own>(
  check: ListedCheck<Rule, Own>,
  asked: readonly string[],
): Effect.Effect<readonly Finding[], ToolError, ToolServices> => {
  const isAsked = placesOf(asked);
  return check.listing.pipe(
    Effect.flatMap((entries) => filesAmong(check.context.root, entries)),
    Effect.flatMap((listed) => lintIn(check)(plannedAmong(check)(listed))),
    Effect.map(Arr.filter(({ file }) => isAsked(file))),
  );
};

/** @internal */
export const checkFiles = <Rule, Own>(
  given: FileCheck<Rule, Own>,
): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* checkAll() {
    const { root, key, arguments: pathspecs } = given.context;
    const entries = yield* listGitEntries(root, pathspecs);
    const listed = yield* filesAmong(root, entries);
    const listing = yield* listingFor(root, pathspecs, entries);
    const check = { ...given, listing };
    const planned = plannedAmong(check)(listed);
    yield* Effect.annotateCurrentSpan(`${key}.files`, Arr.length(planned));
    const findings = yield* Effect.suspend(() => {
      if (check.scope === "file") {
        return checkEachFile(check, planned);
      }
      if (Arr.isReadonlyArrayEmpty(pathspecs) || Arr.isReadonlyArrayEmpty(planned)) {
        return lintIn(check)(planned);
      }
      return checkWithin(check, listed);
    });
    return {
      findings: inOrder(findings),
      files: Arr.length(planned),
      rules: distinctRules(planned),
    };
  });
