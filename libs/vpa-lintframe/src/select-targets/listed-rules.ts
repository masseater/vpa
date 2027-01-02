import { givenFiles } from "@r_masseater/vpa";
import type { defineTool } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";

import type { NativeRule } from "#/addon/index.ts";
import { enabledIds, ruleOf } from "#/resolve-rules/index.ts";
import type { Folded, Override, RuleMeta } from "#/settings/index.ts";
import type { ToolError, ToolServices } from "#/tool-types.ts";

import { isTargetOf, plannedAmong } from "./targets.ts";
import type { Selection } from "./targets.ts";

type ListedRule = Effect.Success<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["rules"]>>
>[number];

type GivenPaths = Parameters<typeof givenFiles>[0];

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
  (files: readonly string[], folded: Folded) =>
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
export const listedRules = <Rule extends RuleMeta, Own>(
  selection: Selection<Rule, Own>,
): ((
  context: GivenPaths["context"],
  all: GivenPaths["listed"],
) => Effect.Effect<readonly ListedRule[], ToolError, ToolServices>) =>
  Effect.fn(function* listed(
    context: GivenPaths["context"],
    all: GivenPaths["listed"],
  ): Effect.fn.Return<readonly ListedRule[], ToolError, ToolServices> {
    const { folded, plugins } = selection.prepared;
    const files = yield* givenFiles({
      context,
      listed: all,
      isTarget: isTargetOf(selection),
    });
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
      Arr.filter(({ count }) => Arr.isReadonlyArrayEmpty(context.arguments) || count > NO_FILES),
    );
  });
