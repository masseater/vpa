import type { mergeOutcomes } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, Predicate, pipe } from "effect";

import type { Planned } from "./group.ts";
import type { RuleSet } from "./rule-set.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

/**
 * @hime5 vpa-lintframe.remember.memory
 * @internal
 */
export interface Memory {
  readonly findings: Option.Option<readonly Finding[]>;
}

/** @internal */
export interface Target<Rule> {
  readonly path: string;
  readonly ruleSet: RuleSet<Rule>;
  readonly memory: Option.Option<Memory>;
}

interface Checking<Rule, Failure, Services> {
  readonly targets: readonly Target<Rule>[];
  readonly lint: (
    planned: readonly Planned<Rule>[],
  ) => Effect.Effect<readonly Finding[], Failure, Services>;
}

/**
 * @hime5 vpa-lintframe.remember.checked
 * @internal
 */
export interface Checked {
  readonly findings: readonly Finding[];
  readonly learned: ReadonlyMap<string, Memory>;
}

/** @hime5 vpa-lintframe.remember.origin */
type Origin = "reading-others" | "new" | "partly-linted" | "unknown";

/** @hime5 vpa-lintframe.remember.sorted */
type Sorted = ReadonlyMap<Origin, readonly Finding[]>;

/** @hime5 vpa-lintframe.remember.lint-whole */
const LINT_WHOLE: Memory = { findings: Option.none() };

const rememberedOf = ({ memory }: Target<unknown>): Option.Option<readonly Finding[]> =>
  pipe(
    memory,
    Option.flatMap(({ findings }) => findings),
  );

const readsOthers = ({ ruleSet }: Target<unknown>): boolean =>
  Arr.isReadonlyArrayNonEmpty(ruleSet.readingOthers);

/** @internal */
export const isLeftToLint = (target: Target<unknown>): boolean =>
  readsOthers(target) || Option.isNone(rememberedOf(target));

const wholePlan = <Rule>({ path, ruleSet }: Target<Rule>): Planned<Rule> => ({
  path,
  rules: ruleSet.rules,
});

const firstPlan = <Rule>(target: Target<Rule>): Planned<Rule> =>
  Option.match(rememberedOf(target), {
    onNone: () => wholePlan(target),
    onSome: () => ({ path: target.path, rules: target.ruleSet.readingOthers }),
  });

const idsReadingOthers = (targets: readonly Target<unknown>[]): ReadonlySet<string> => {
  const ruleSets = new Set(
    pipe(
      targets,
      Arr.map(({ ruleSet }) => ruleSet),
    ),
  );
  return new Set(
    pipe(
      Arr.fromIterable(ruleSets),
      Arr.flatMap(({ readingOthers }) => readingOthers),
      Arr.map(({ id }) => id),
    ),
  );
};

const originIn = (
  targets: readonly Target<unknown>[],
  readingOthers: ReadonlySet<string>,
): ((finding: Finding) => Origin) => {
  const byPath = new Map(
    pipe(
      targets,
      Arr.map((target) => [target.path, target]),
    ),
  );
  return ({ file, rule }) => {
    if (readingOthers.has(rule)) {
      return "reading-others";
    }
    const target = Option.fromUndefinedOr(byPath.get(file));
    if (Option.exists(target, (found) => Option.isNone(rememberedOf(found)))) {
      return "new";
    }
    if (Option.exists(target, readsOthers)) {
      return "partly-linted";
    }
    return "unknown";
  };
};

const pathsOf = (findings: readonly Finding[]): ReadonlySet<string> =>
  new Set(
    pipe(
      findings,
      Arr.map(({ file }) => file),
    ),
  );

const foundAs = (sorted: Sorted, origin: Origin): readonly Finding[] => sorted.get(origin) ?? [];

const memoryOf = (target: Target<unknown>, found: readonly Finding[]): Memory => {
  const isOwn = ({ rule }: Finding): boolean => !target.ruleSet.ids.has(rule);
  if (readsOthers(target) && pipe(found, Arr.some(isOwn))) {
    return LINT_WHOLE;
  }
  return { findings: Option.some(found) };
};

const learnedFrom = (
  targets: readonly Target<unknown>[],
  sorted: Sorted,
): ReadonlyMap<string, Memory> => {
  if (sorted.has("unknown")) {
    return new Map();
  }
  const again = pathsOf(foundAs(sorted, "partly-linted"));
  const found = Map.groupBy(foundAs(sorted, "new"), ({ file }) => file);
  return new Map([
    ...pipe(
      targets,
      Arr.filter(({ memory }) => Option.isNone(memory)),
      Arr.map((target) => [target.path, memoryOf(target, found.get(target.path) ?? [])] as const),
    ),
    ...pipe(
      Arr.fromIterable(again),
      Arr.map((path) => [path, LINT_WHOLE] as const),
    ),
  ]);
};

/** @internal */
export const checkRemembering = <Rule, Failure, Services>({
  targets,
  lint,
}: Checking<Rule, Failure, Services>): Effect.Effect<Checked, Failure, Services> =>
  Effect.gen(function* remembering() {
    const readingOthers = idsReadingOthers(targets);
    const first = yield* lint(pipe(targets, Arr.map(firstPlan)));
    const sorted = Map.groupBy(first, originIn(targets, readingOthers));
    const again = pathsOf(foundAs(sorted, "partly-linted"));
    const isAgain = ({ path }: Target<Rule>): boolean => again.has(path);
    const second = yield* lint(pipe(targets, Arr.filter(isAgain), Arr.map(wholePlan)));
    const findings = [
      ...pipe(
        targets,
        Arr.filter(Predicate.not(isAgain)),
        Arr.map(rememberedOf),
        Arr.getSomes,
        Arr.flatten,
      ),
      ...foundAs(sorted, "reading-others"),
      ...foundAs(sorted, "new"),
      ...foundAs(sorted, "unknown"),
      ...pipe(
        second,
        Arr.filter(({ rule }) => !readingOthers.has(rule)),
      ),
    ];
    return { findings, learned: learnedFrom(targets, sorted) };
  });
