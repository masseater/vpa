import { checksFailed, mergeOutcomes } from "@r_masseater/vpa";
import { normalizeTextlintFilterRuleKey } from "@textlint/utils";
import { Array as Arr, Effect, Option, pipe } from "effect";
import type { FileSystem, Path } from "effect";

import type { PassSettings } from "#/settings.ts";
import type { Outcome, ToolError } from "#/tool-types.ts";

import { lintFile } from "./text-file.ts";
import { descriptorOf } from "./textlint-descriptor.ts";

/** @hime5 vpa-textlint.textlint.concurrency */
const CONCURRENCY = 8;

/** @hime5 vpa-textlint.textlint.directive-filter */
const DIRECTIVE_FILTER = "comments";

/** @hime5 vpa-textlint.textlint.no-rules */
const NO_RULES = 0;

/**
 * @hime5 vpa-textlint.textlint.pass
 * @internal
 */
export interface Pass {
  readonly source: Option.Option<string>;
  readonly config: PassSettings;
  readonly files: readonly string[];
}

/** @hime5 vpa-textlint.textlint.linting */
interface Linting {
  readonly root: string;
  readonly configured: readonly Pass[];
  readonly passes: Arr.NonEmptyReadonlyArray<Pass>;
}

const withoutRules = ({ source }: Pass): Effect.Effect<Outcome, ToolError> =>
  Option.match(source, {
    onNone: () => Effect.succeed({ findings: [], rules: NO_RULES }),
    onSome: (name) =>
      Effect.fail(
        checksFailed(`${name} の有効なルールが 0 個\n  vite.config.ts の textlint を確かめる`),
      ),
  });

const lintPass = (
  root: string,
): ((pass: Pass) => Effect.Effect<Outcome, ToolError, FileSystem.FileSystem | Path.Path>) =>
  Effect.fn(function* lint(
    pass: Pass,
  ): Effect.fn.Return<Outcome, ToolError, FileSystem.FileSystem | Path.Path> {
    const descriptor = yield* descriptorOf(root, pass.config);
    const rules = descriptor.rule.descriptors.length;
    if (rules === NO_RULES) {
      return yield* withoutRules(pass);
    }
    const linted = yield* Effect.forEach(
      pass.files,
      lintFile({ root, descriptor, options: descriptor.toKernelOptions() }),
      { concurrency: CONCURRENCY },
    );
    return { findings: Arr.flatten(linted), files: linted.length, rules };
  });

const readsDirectives =
  (root: string) =>
  ({ config }: Pass): Effect.Effect<boolean, ToolError, Path.Path> =>
    descriptorOf(root, config).pipe(
      Effect.map(({ filterRule }) =>
        pipe(
          filterRule.descriptors,
          Arr.some(({ id }) => normalizeTextlintFilterRuleKey(id) === DIRECTIVE_FILTER),
        ),
      ),
    );

const refuseDirectives = ({
  root,
  configured,
}: Linting): Effect.Effect<void, ToolError, Path.Path> =>
  Effect.findFirst(configured, readsDirectives(root)).pipe(
    Effect.filterOrFail(Option.isNone, () =>
      checksFailed(
        "vite.config.ts の textlint の filters で comments は有効にできない\n  文書のコメントで指摘を消さず、文かルールの設定を直す",
      ),
    ),
    Effect.asVoid,
  );

/** @internal */
export const lintPasses: (
  linting: Linting,
) => Effect.Effect<Outcome, ToolError, FileSystem.FileSystem | Path.Path> = Effect.fn(
  function* lintPasses(
    linting: Linting,
  ): Effect.fn.Return<Outcome, ToolError, FileSystem.FileSystem | Path.Path> {
    const { root, passes } = linting;
    yield* refuseDirectives(linting);
    const outcomes = yield* Effect.forEach(passes, lintPass(root), { concurrency: 1 });
    return mergeOutcomes(outcomes);
  },
);
