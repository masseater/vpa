import { listGitFiles } from "@r_masseater/vpa";
import type { defineTool, installAll } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

import { enabledIds, ruleOf } from "./active.ts";
import type { Folded } from "./fold.ts";
import type { NativeRule } from "./native-rule.ts";
import type { Override, RuleMeta } from "./settings.ts";
import { plannedAmong } from "./targets.ts";
import type { Selection } from "./targets.ts";

type ListedRule = Effect.Success<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["rules"]>>
>[number];

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @hime5 vpa-lintframe.listed-rules.negation */
const NEGATION = "!";

/** @hime5 vpa-lintframe.listed-rules.no-files */
const NO_FILES = 0;

const without: (globs: readonly string[]) => readonly string[] = Arr.map(
  (glob) => `${NEGATION}${glob}`,
);

const globsWritten =
  (id: string) =>
  ({ files, rules }: Override): readonly string[] =>
    pipe(
      Rec.get(rules, id),
      Option.match({
        onNone: () => [],
        onSome: (entry) => {
          if (entry === "off") {
            return without(files);
          }
          return files;
        },
      }),
    );

const globsOf =
  (files: readonly string[], folded: Folded<unknown, unknown>) =>
  (id: string): readonly string[] => {
    const base = pipe(
      Rec.get(folded.rules, id),
      Option.filter(({ isOn }) => isOn),
      Option.match({ onNone: () => [], onSome: () => files }),
    );
    const overridden = pipe(folded.overrides, Arr.flatMap(globsWritten(id)));
    return [...base, ...overridden, ...without(folded.ignores)];
  };

/** @internal */
export const listedRules =
  <Rule extends RuleMeta, Own>(selection: Selection<Rule, Own>) =>
  (
    root: string,
    given: readonly string[],
  ): Effect.Effect<readonly ListedRule[], ToolError, ToolServices> =>
    Effect.gen(function* listed() {
      const { folded, plugins } = selection.prepared;
      const files = yield* listGitFiles(root, given);
      const uses = pipe(
        plannedAmong(selection)(files),
        Arr.flatMap(({ rules }) => rules),
        Arr.groupBy(({ id }) => id),
      );
      const globs = globsOf(selection.files, folded);
      const describe = (id: string): Option.Option<ListedRule> =>
        pipe(
          ruleOf<Rule | NativeRule>(plugins)(id),
          Option.map(({ meta: { description } }) => ({
            id,
            description,
            files: globs(id),
            count: Arr.length(uses[id] ?? []),
          })),
        );
      return pipe(
        enabledIds(folded),
        Arr.sortWith((id) => id, Str.Order),
        Arr.map(describe),
        Arr.getSomes,
        Arr.filter(({ count }) => Arr.isReadonlyArrayEmpty(given) || count > NO_FILES),
      );
    });
