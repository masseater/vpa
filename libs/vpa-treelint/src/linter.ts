import { defineTool } from "@r_masseater/vpa";
import { defineLinter } from "@r_masseater/vpa-lintframe";

import type { Languages } from "#/read-trees/index.ts";
import type { OptionFields, Rule, WrittenRule } from "#/run-rules/index.ts";
import manifest from "#package.json" with { type: "json" };

import { lint } from "./lint.ts";
import { OwnSchema } from "./settings.ts";

type Frame = ReturnType<typeof defineLinter<Rule, typeof OwnSchema.fields>>;

/** @hime5 vpa-treelint.linter.linter */
const LINTER: Frame = defineLinter({
  files: ["**/*.json", "**/*.jsonc", "**/*.yaml", "**/*.yml", "**/*.md"],
  scope: "file",
  settings: OwnSchema,
  lint,
});

/** @hime5 vpa-treelint.linter.treelint */
const TREELINT: ReturnType<typeof defineTool<"treelint", Frame["settings"]["Type"], unknown>> =
  defineTool({
    key: "treelint",
    manifest,
    module: import.meta.url,
    settings: LINTER.settings,
    takes: "pathspecs",
    fixes: true,
    check: LINTER.check,
    rules: LINTER.rules,
  });

/** @stability experimental */
export const treelint = (): typeof TREELINT => TREELINT;

export const defineRule = <Reads extends keyof Languages, Own extends OptionFields>(
  rule: WrittenRule<Reads, Own>,
): WrittenRule<Reads, Own> => rule;

export const definePlugin: Frame["definePlugin"] = LINTER.definePlugin;

export const nativePlugin: Frame["nativePlugin"] = LINTER.nativePlugin;
