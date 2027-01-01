import type { defineTool, installAll, mergeOutcomes } from "@r_masseater/vpa";
import { Effect } from "effect";

import { allFilesIn } from "./all-files.ts";
import { checkFiles } from "./check-files/index.ts";
import type { FileCheck } from "./lint-file/index.ts";
import { preparedOf } from "./resolve-rules/index.ts";
import type { PrepareRequest } from "./resolve-rules/index.ts";
import { listedRules } from "./select-targets/index.ts";
import type { LintSettings, RuleMeta } from "./settings/index.ts";

type Outcome = ReturnType<typeof mergeOutcomes>;

type ToolContext<Given> = Parameters<
  NonNullable<Parameters<typeof defineTool<string, Given, unknown>>[0]["check"]>
>[0];

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

type CheckedLinter<Rule, Own> = PrepareRequest<Rule, Own>["linter"] &
  Pick<FileCheck<Rule, Own>, "lint">;

/** @internal */
export const checkBy =
  <Rule extends RuleMeta, Own>(linter: CheckedLinter<Rule, Own>) =>
  (
    context: ToolContext<LintSettings<Rule, Own>>,
  ): Effect.Effect<Outcome, ToolError, ToolServices> =>
    Effect.gen(function* checked() {
      const all = yield* allFilesIn(context.root);
      const { settings } = context;
      const prepared = yield* preparedOf({ linter, settings, files: all.files });
      const { files, scope, lint } = linter;
      return yield* checkFiles({ files, scope, lint, context, prepared, all });
    });

/** @internal */
export const rulesBy =
  <Rule extends RuleMeta, Own>(linter: PrepareRequest<Rule, Own>["linter"]) =>
  ({
    root,
    settings,
    arguments: given,
  }: ToolContext<LintSettings<Rule, Own>>): Effect.Effect<
    Effect.Success<ReturnType<ReturnType<typeof listedRules>>>,
    ToolError,
    ToolServices
  > =>
    Effect.gen(function* rules() {
      const { files } = yield* allFilesIn(root);
      const prepared = yield* preparedOf({ linter, settings, files });
      return yield* listedRules({ files: linter.files, prepared })(root, given);
    });
