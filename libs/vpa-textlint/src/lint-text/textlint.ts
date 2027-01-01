import { checksFailed, mergeOutcomes } from "@r_masseater/vpa";
import type { installAll } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, pipe } from "effect";
import type { FileSystem, Path } from "effect";

import type { PassSettings, Settings } from "#/settings.ts";

import { lintFile } from "./text-file.ts";
import type { Linted } from "./text-file.ts";
import { descriptorOf } from "./textlint-descriptor.ts";
import { readsDirectives, unusedIn } from "./unused-directives.ts";

type Outcome = ReturnType<typeof mergeOutcomes>;

type ToolError = Effect.Error<typeof installAll>;

/** @hime5 vpa-textlint.textlint.concurrency */
const CONCURRENCY = 8;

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
  readonly reportUnusedDirectives: Settings["reportUnusedDirectives"];
}

/** @hime5 vpa-textlint.textlint.linted-pass */
interface LintedPass {
  readonly outcome: Outcome;
  readonly linted: readonly Linted[];
}

const withoutRules = ({ source }: Pass): Effect.Effect<LintedPass, ToolError> =>
  Option.match(source, {
    onNone: () => Effect.succeed({ outcome: { findings: [], rules: NO_RULES }, linted: [] }),
    onSome: (name) =>
      Effect.fail(
        checksFailed(`${name} の有効なルールが 0 個\n  vite.config.ts の textlint を確かめる`),
      ),
  });

const lintPass =
  (root: string) =>
  (pass: Pass): Effect.Effect<LintedPass, ToolError, FileSystem.FileSystem | Path.Path> =>
    Effect.gen(function* lint() {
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
      const findings = pipe(
        linted,
        Arr.flatMap((one) => one.findings),
      );
      return { outcome: { findings, files: linted.length, rules }, linted };
    });

const readsComments =
  (root: string) =>
  ({ config }: Pass): Effect.Effect<boolean, ToolError, Path.Path> =>
    descriptorOf(root, config).pipe(
      Effect.map(({ filterRule }) =>
        pipe(
          filterRule.descriptors,
          Arr.some(({ id }) => readsDirectives(id)),
        ),
      ),
    );

const refuseUnread = ({
  root,
  configured,
  reportUnusedDirectives,
}: Linting): Effect.Effect<void, ToolError, Path.Path> => {
  if (reportUnusedDirectives !== true) {
    return Effect.void;
  }
  return Effect.findFirst(configured, readsComments(root)).pipe(
    Effect.filterOrFail(Option.isSome, () =>
      checksFailed(
        "vite.config.ts の textlint の reportUnusedDirectives は、filters の comments が有効でないと何も調べない",
      ),
    ),
    Effect.asVoid,
  );
};

const unusedOf = (
  passes: readonly LintedPass[],
  reportUnusedDirectives: Settings["reportUnusedDirectives"],
): Outcome => {
  if (reportUnusedDirectives !== true) {
    return { findings: [] };
  }
  const directives = pipe(
    passes,
    Arr.flatMap(({ linted }) => linted),
    Arr.map((one) => one.directives),
  );
  return { findings: unusedIn(directives) };
};

/** @internal */
export const lintPasses = (
  linting: Linting,
): Effect.Effect<Outcome, ToolError, FileSystem.FileSystem | Path.Path> =>
  Effect.gen(function* lint() {
    const { root, passes, reportUnusedDirectives } = linting;
    yield* refuseUnread(linting);
    const linted = yield* Effect.forEach(passes, lintPass(root), { concurrency: 1 });
    const outcomes = pipe(
      linted,
      Arr.map(({ outcome }) => outcome),
    );
    return mergeOutcomes([...outcomes, unusedOf(linted, reportUnusedDirectives)]);
  });
