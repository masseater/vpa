import type { defineTool } from "@r_masseater/vpa";
import { Effect } from "effect";

import { allFilesIn } from "./all-files.ts";
import { checkFiles } from "./check-files/index.ts";
import type { FileCheck } from "./lint-file/index.ts";
import { preparedOf } from "./resolve-rules/index.ts";
import type { PrepareRequest } from "./resolve-rules/index.ts";
import { listedRules } from "./select-targets/index.ts";
import type { LintSettings, RuleMeta } from "./settings/index.ts";
import type { Outcome, ToolError, ToolServices } from "./tool-types.ts";

type ToolContext<Given> = Parameters<
  NonNullable<Parameters<typeof defineTool<string, Given, unknown>>[0]["check"]>
>[0];

type CheckedLinter<Rule, Own> = PrepareRequest<Rule, Own>["linter"] &
  Pick<FileCheck<Rule, Own>, "lint">;

/** @internal */
export const checkBy = <Rule extends RuleMeta, Own>(
  linter: CheckedLinter<Rule, Own>,
): ((
  context: ToolContext<LintSettings<Rule, Own>>,
) => Effect.Effect<Outcome, ToolError, ToolServices>) =>
  Effect.fn(function* checked(
    context: ToolContext<LintSettings<Rule, Own>>,
  ): Effect.fn.Return<Outcome, ToolError, ToolServices> {
    const all = yield* allFilesIn(context.root);
    const { settings } = context;
    const prepared = yield* preparedOf({ linter, settings, files: all.files });
    const { files, scope, lint } = linter;
    return yield* checkFiles({ files, scope, lint, context, prepared, all });
  });

/** @internal */
export const rulesBy = <Rule extends RuleMeta, Own>(
  linter: PrepareRequest<Rule, Own>["linter"],
): ((
  context: ToolContext<LintSettings<Rule, Own>>,
) => Effect.Effect<
  Effect.Success<ReturnType<ReturnType<typeof listedRules>>>,
  ToolError,
  ToolServices
>) =>
  Effect.fn(function* rules(
    context: ToolContext<LintSettings<Rule, Own>>,
  ): Effect.fn.Return<
    Effect.Success<ReturnType<ReturnType<typeof listedRules>>>,
    ToolError,
    ToolServices
  > {
    const { settings } = context;
    const { files } = yield* allFilesIn(context.root);
    const prepared = yield* preparedOf({ linter, settings, files });
    const all = yield* files;
    return yield* listedRules({ files: linter.files, prepared })(context, all);
  });
