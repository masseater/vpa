import { listGitFiles, mergeOutcomes } from "@r_masseater/vpa";
import type { defineTool, installAll } from "@r_masseater/vpa";
import { Effect, Array as Arr, pipe } from "effect";

import type { Settings } from "./settings.ts";
import { lintTexts } from "./textlint.ts";

type ToolContext = Parameters<
  NonNullable<Parameters<typeof defineTool<string, Settings, unknown>>[0]["check"]>
>[0];

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

type Outcome = ReturnType<typeof mergeOutcomes>;

/** @hime5 vpa-textlint.text-checks.markdown */
const MARKDOWN = "*.md";

/** @hime5 vpa-textlint.text-checks.glob-pathspec */
const GLOB_PATHSPEC = ":(glob)";

const markdownFiles = (
  root: string,
  ignores: readonly string[] = [],
): ReturnType<typeof listGitFiles> =>
  listGitFiles(root, [
    MARKDOWN,
    ...pipe(
      ignores,
      Arr.map((glob) => `:(glob,exclude)${glob}`),
    ),
  ]);

const sourceFiles = (root: string, files: readonly string[]): ReturnType<typeof listGitFiles> =>
  listGitFiles(
    root,
    pipe(
      files,
      Arr.map((glob) => `${GLOB_PATHSPEC}${glob}`),
    ),
  );

/** @internal */
export const textlintCheck = ({
  root,
  settings,
}: ToolContext): Effect.Effect<Outcome, ToolError, ToolServices> => {
  const markdown = markdownFiles(root, settings.ignores).pipe(
    Effect.flatMap((files) => lintTexts(settings, root, files)),
  );
  const {
    presets = {},
    filterModules = {},
    pluginModules = {},
    reportUnusedDirectives = false,
  } = settings;
  const sources = pipe(
    settings.sources ?? [],
    Arr.map(({ files, ...source }) =>
      Effect.flatMap(sourceFiles(root, files), (listed) =>
        lintTexts(
          { ...source, presets, filterModules, pluginModules, reportUnusedDirectives },
          root,
          listed,
        ),
      ),
    ),
  );
  return Effect.all([markdown, ...sources], { concurrency: 1 }).pipe(Effect.map(mergeOutcomes));
};
