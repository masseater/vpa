import { checksFailed, listGitFiles } from "@r_masseater/vpa";
import type { defineTool, installAll, mergeOutcomes } from "@r_masseater/vpa";
import { attempt } from "@r_masseater/vpa/download";
import { Array as Arr, Effect, HashSet, Option, pipe } from "effect";

import type { Settings, TextlintSource } from "./settings.ts";
import type { Pass } from "./textlint.ts";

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

const markdownPass = (
  root: string,
  { ignores = [], ...config }: Settings,
): Effect.Effect<Pass, ToolError, ToolServices> =>
  listGitFiles(root, [
    MARKDOWN,
    ...pipe(
      ignores,
      Arr.map((glob) => `:(glob,exclude)${glob}`),
    ),
  ]).pipe(Effect.map((files) => ({ source: Option.none(), config, files })));

const filesOf = (
  root: string,
  source: string,
  glob: string,
): Effect.Effect<readonly string[], ToolError, ToolServices> =>
  listGitFiles(root, [`:(glob)${glob}`]).pipe(
    Effect.filterOrFail(Arr.isReadonlyArrayNonEmpty, () =>
      checksFailed(
        `vpa-textlint: ${source}.files の ${glob} に合うファイルが 0 件\n  vite.config.ts の textlint を確かめる`,
      ),
    ),
  );

const sourcePass =
  (root: string, { presets = {}, filterModules = {}, pluginModules = {} }: Settings) =>
  (
    { files: globs, ...own }: TextlintSource,
    index: number,
  ): Effect.Effect<Pass, ToolError, ToolServices> => {
    const source = `sources[${index}]`;
    return Effect.forEach(globs, (glob) => filesOf(root, source, glob), {
      concurrency: "unbounded",
    }).pipe(
      Effect.map((listed) => ({
        source: Option.some(source),
        config: { ...own, presets, filterModules, pluginModules },
        files: pipe(listed, Arr.flatten, Arr.dedupe),
      })),
    );
  };

const passesOf = (
  root: string,
  settings: Settings,
): Effect.Effect<readonly Pass[], ToolError, ToolServices> => {
  const sources = pipe(settings.sources ?? [], Arr.map(sourcePass(root, settings)));
  return Effect.all([markdownPass(root, settings), ...sources], { concurrency: "unbounded" });
};

const selectionOf = (
  root: string,
  pathspecs: readonly string[],
): Effect.Effect<(pass: Pass) => Pass, ToolError, ToolServices> =>
  Arr.match(pathspecs, {
    onEmpty: () => Effect.succeed((pass: Pass) => pass),
    onNonEmpty: (given) =>
      listGitFiles(root, given).pipe(
        Effect.map(HashSet.fromIterable),
        Effect.map((selected) => (pass: Pass) => ({
          ...pass,
          files: pipe(
            pass.files,
            Arr.filter((file) => HashSet.has(selected, file)),
          ),
        })),
      ),
  });

/** @internal */
export const textlintCheck = ({
  root,
  settings,
  arguments: pathspecs,
}: ToolContext): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* check() {
    const [narrowed, configured] = yield* Effect.all(
      [selectionOf(root, pathspecs), passesOf(root, settings)],
      { concurrency: "unbounded" },
    );
    const passes = pipe(
      configured,
      Arr.map(narrowed),
      Arr.filter(({ files }) => Arr.isReadonlyArrayNonEmpty(files)),
    );
    if (!Arr.isReadonlyArrayNonEmpty(passes)) {
      return NOTHING;
    }
    const { lintPasses } = yield* attempt("textlint")(() => import("./textlint.ts"));
    return yield* lintPasses({
      root,
      passes,
      reportUnusedDirectives: settings.reportUnusedDirectives,
    });
  });
