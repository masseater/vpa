import { attempt, listGitFiles } from "@r_masseater/vpa";
import type { defineTool, installAll, mergeOutcomes } from "@r_masseater/vpa";
import { Array as Arr, Effect, HashSet, pipe } from "effect";

import type { Settings } from "./settings.ts";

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

const markdownIn = (
  root: string,
  { ignores = [] }: Settings,
): Effect.Effect<readonly string[], ToolError, ToolServices> =>
  listGitFiles(root, [
    MARKDOWN,
    ...pipe(
      ignores,
      Arr.map((glob) => `:(glob,exclude)${glob}`),
    ),
  ]);

const selectedBy = (
  root: string,
  pathspecs: readonly string[],
): Effect.Effect<(file: string) => boolean, ToolError, ToolServices> =>
  Arr.match(pathspecs, {
    onEmpty: () => Effect.succeed(() => true),
    onNonEmpty: (given) =>
      listGitFiles(root, given).pipe(
        Effect.map((files) => {
          const selected = HashSet.fromIterable(files);
          return (file) => HashSet.has(selected, file);
        }),
      ),
  });

/** @internal */
export const textlintCheck = ({
  root,
  settings,
  arguments: pathspecs,
}: ToolContext): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* check() {
    const [isSelected, listed] = yield* Effect.all(
      [selectedBy(root, pathspecs), markdownIn(root, settings)],
      { concurrency: "unbounded" },
    );
    const files = pipe(listed, Arr.filter(isSelected));
    if (!Arr.isReadonlyArrayNonEmpty(files)) {
      return NOTHING;
    }
    const { lintFiles } = yield* attempt("textlint")(() => import("./textlint.ts"));
    return yield* lintFiles({ root, settings, files });
  });
