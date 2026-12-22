import type { mergeOutcomes, installAll, defineTool } from "@r_masseater/vpa";
import { Array as Arr, Effect, pipe } from "effect";

import { activeRules } from "./active.ts";
import { checkEachFile } from "./each-file.ts";
import type { FileCheck } from "./file-check.ts";
import { grouped } from "./group.ts";
import type { Planned } from "./group.ts";
import type { NativeRule } from "./native-rule.ts";
import { targetFiles } from "./targets.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type Outcome = ReturnType<typeof mergeOutcomes>;

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

const distinctRules = (planned: readonly Planned<unknown>[]): number =>
  pipe(
    planned,
    Arr.flatMap(({ rules }) =>
      pipe(
        rules,
        Arr.map(({ id }) => id),
      ),
    ),
    Arr.dedupe,
    Arr.length,
  );

const checkRepository = <Rule, Own>(
  check: FileCheck<Rule, Own>,
  planned: readonly Planned<Rule | NativeRule>[],
): Effect.Effect<readonly Finding[], ToolError, ToolServices> =>
  Arr.match(grouped(planned), {
    onEmpty: () => Effect.succeed<readonly Finding[]>([]),
    onNonEmpty: ([group]) =>
      check.lint({
        root: check.context.root,
        groups: [
          {
            files: pipe(
              planned,
              Arr.map(({ path }) => path),
            ),
            rules: group.rules,
          },
        ],
        settings: check.prepared.folded.own,
      }),
  });

/** @internal */
export const checkFiles = <Rule, Own>(
  check: FileCheck<Rule, Own>,
): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* checkAll() {
    const { context, prepared } = check;
    const targets = yield* targetFiles({
      root: context.root,
      files: check.files,
      ignores: prepared.folded.ignores,
      given: context.arguments,
    });
    const active = activeRules(prepared.folded, prepared.plugins);
    const planned = pipe(
      targets,
      Arr.map((path): Planned<Rule | NativeRule> => ({ path, rules: active(path) })),
    );
    const findings = yield* Effect.suspend(() => {
      if (check.scope === "file") {
        return checkEachFile(check, planned);
      }
      return checkRepository(check, planned);
    });
    return { findings, files: Arr.length(targets), rules: distinctRules(planned) };
  });
