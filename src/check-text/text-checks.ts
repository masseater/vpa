import { Effect, Array as Arr, pipe } from "effect";

import { withSection } from "#/check/index.ts";
import { listCommitMessages, listGitFiles } from "#/git.ts";
import { mergeReports } from "#/report.ts";

import { lintCommitMessages } from "./commitlint.ts";
import { lintTexts } from "./textlint.ts";

/**
 * Pathspec of the Markdown files that textlint always checks.
 * @hime5 vite-plus-adopt.text-checks.markdown
 */
const MARKDOWN = "*.md";

/**
 * Git pathspec magic that makes a configured source pattern match as a glob.
 * @hime5 vite-plus-adopt.text-checks.glob-pathspec
 */
const GLOB_PATHSPEC = ":(glob)";

/** Lists the tracked Markdown files, leaving out the configured ignores. */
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

/** Lists the tracked files that match the globs of one configured source. */
const sourceFiles = (root: string, files: readonly string[]): ReturnType<typeof listGitFiles> =>
  listGitFiles(
    root,
    pipe(
      files,
      Arr.map((glob) => `${GLOB_PATHSPEC}${glob}`),
    ),
  );

/**
 * Runs textlint over the Markdown files and every configured source group, merging their reports
 * into one section.
 * @internal
 */
export const textlintCheck = withSection("textlint", (config, { root }) => {
  const markdown = markdownFiles(root, config.ignores).pipe(
    Effect.flatMap((files) => lintTexts(config, root, files)),
  );
  const {
    presets = {},
    filterModules = {},
    pluginModules = {},
    reportUnusedDirectives = false,
  } = config;
  const sources = pipe(
    config.sources ?? [],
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
  return Effect.all([markdown, ...sources], { concurrency: 1 }).pipe(Effect.map(mergeReports));
});

/**
 * Lints the commit messages of the checked range with commitlint.
 * @internal
 */
export const commitlintCheck = withSection("commitlint", (config, { root, range }) =>
  listCommitMessages(root, range).pipe(
    Effect.flatMap((messages) => lintCommitMessages(config, root, messages)),
  ),
);
