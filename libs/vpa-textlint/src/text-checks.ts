import { listGitFiles, listTargets } from "@r_masseater/vpa";
import type { defineTool, installAll, mergeOutcomes } from "@r_masseater/vpa";
import { Array as Arr, Effect, HashSet, pipe } from "effect";

import type { Settings } from "./settings.ts";
import { lintFiles } from "./textlint.ts";

type Outcome = ReturnType<typeof mergeOutcomes>;

type ToolContext = Parameters<
  NonNullable<Parameters<typeof defineTool<string, Settings, unknown>>[0]["check"]>
>[0];

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @hime5 vpa-textlint.text-checks.markdown */
const MARKDOWN = "*.md";

/** @hime5 vpa-textlint.text-checks.nothing */
const NOTHING: Outcome = { findings: [], files: 0 };

const lintedIn = ({
  root,
  settings: { ignores = [] },
}: ToolContext): Effect.Effect<readonly string[], ToolError, ToolServices> =>
  listGitFiles(root, [
    MARKDOWN,
    ...pipe(
      ignores,
      Arr.map((glob) => `:(glob,exclude)${glob}`),
    ),
  ]);

const askedAmong = (
  context: ToolContext,
  linted: readonly string[],
): Effect.Effect<readonly string[], ToolError, ToolServices> =>
  Arr.match(context.arguments, {
    onEmpty: () => Effect.succeed(linted),
    onNonEmpty: () => {
      const targets = HashSet.fromIterable(linted);
      return listTargets(context, (file) => HashSet.has(targets, file));
    },
  });

/** @internal */
export const textlintCheck = (
  context: ToolContext,
): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* check() {
    const { root, settings } = context;
    const linted = yield* lintedIn(context);
    const files = yield* askedAmong(context, linted);
    if (!Arr.isReadonlyArrayNonEmpty(files)) {
      return NOTHING;
    }
    return yield* lintFiles({ root, settings, files });
  });
