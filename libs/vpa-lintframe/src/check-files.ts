import type { Finding, Outcome, ToolContext, ToolError, ToolServices } from "@r_masseater/vpa";
import { Array as Arr, Effect, pipe } from "effect";

import { activeRules } from "./active.ts";
import type { NativeRule } from "./addon/native.ts";
import { checkEachFile } from "./each-file.ts";
import { grouped } from "./group.ts";
import type { LintGroup, Planned } from "./group.ts";
import type { Prepared } from "./prepare.ts";
import { targetFiles } from "./targets.ts";

/**
 * @hime5 vpa-lintframe.check-files.lint-of
 * @internal
 */
export type LintOf<Rule, Own> = (call: {
  readonly root: string;
  readonly groups: readonly LintGroup<Rule>[];
  readonly settings: Own;
}) => Effect.Effect<readonly Finding[], ToolError, ToolServices>;

/**
 * @hime5 vpa-lintframe.check-files.file-check
 * @internal
 */
export interface FileCheck<Rule, Own> {
  readonly files: readonly string[];
  readonly scope: "file" | "repository";
  readonly lint: LintOf<Rule | NativeRule, Own>;
  readonly context: Omit<ToolContext<unknown>, "settings">;
  readonly prepared: Prepared<Rule, Own>;
}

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
