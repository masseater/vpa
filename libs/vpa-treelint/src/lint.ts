import type { defineTool } from "@r_masseater/vpa";
import type { defineLinter } from "@r_masseater/vpa-lintframe";
import { runningRule } from "@r_masseater/vpa-lintframe";
import { checkNative, isNativeRule } from "@r_masseater/vpa-lintframe/addon";
import { Array as Arr, Effect, Option, pipe } from "effect";

import { duringRules, readTrees } from "#/read-trees/index.ts";
import type { ToolError, TreeFile } from "#/read-trees/index.ts";
import { runRule } from "#/run-rules/index.ts";
import type { ActiveRule, Finding, Rule } from "#/run-rules/index.ts";

import { filesAmong, undeclaredRead } from "./other-files.ts";
import type { OwnSchema } from "./settings.ts";

type LintCall = Parameters<
  Parameters<typeof defineLinter<Rule, typeof OwnSchema.fields>>[0]["lint"]
>[0];

type LintGroup = LintCall["groups"][number];

type Active = LintGroup["rules"][number];

type NativeRule = Parameters<ReturnType<typeof checkNative>>[0][number]["rule"];

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @hime5 vpa-treelint.lint.syntax */
const SYNTAX = "treelint/syntax";

const isNative = (active: Active): active is ActiveRule<NativeRule> => isNativeRule(active.rule);

const isScript = (active: Active): active is ActiveRule<Rule> => !isNativeRule(active.rule);

const readsOthers = ({ rule }: ActiveRule<Rule>): boolean => rule.meta.readsOtherFiles === true;

const problemIn = ({ path, problem }: TreeFile): readonly Finding[] =>
  pipe(
    problem,
    Option.map(({ line, column, message }) => ({
      file: path,
      line,
      column,
      rule: SYNTAX,
      message,
    })),
    Option.toArray,
  );

const listedFiles = ({
  listing,
}: LintCall): Effect.Effect<readonly string[], ToolError, ToolServices> =>
  pipe(
    listing,
    Effect.map((entries) =>
      pipe(
        entries,
        Arr.filter(({ kind }) => kind === "file"),
        Arr.map(({ path }) => path),
      ),
    ),
  );

const lintGroup =
  (root: string, listed: readonly string[]) =>
  (group: LintGroup): Effect.Effect<readonly Finding[], ToolError> =>
    Effect.gen(function* lintGroupOf() {
      const files = yield* readTrees(root, group.files);
      const natives = yield* checkNative({
        root,
        files: pipe(
          files,
          Arr.filter(({ problem }) => Option.isNone(problem)),
          Arr.map(({ path, written }) => ({ path, text: written })),
        ),
        read: {},
      })(pipe(group.rules, Arr.filter(isNative)));
      const { placeFixes, readMore } = yield* duringRules(root);
      const filesIn = filesAmong({ listed, read: readMore });
      const runOn =
        (file: TreeFile) =>
        (active: ActiveRule<Rule>): Effect.Effect<readonly Finding[], ToolError> =>
          pipe(
            Effect.sync(() =>
              runRule({
                file,
                active,
                placeFixes: (fixes) => placeFixes({ written: file.written, fixes }),
                filesIn: (globs) => {
                  if (readsOthers(active)) {
                    return filesIn(globs);
                  }
                  throw undeclaredRead(active.id);
                },
              }),
            ),
            runningRule({ id: active.id, file: file.path }),
          );
      const scripts = pipe(group.rules, Arr.filter(isScript));
      const scripted = yield* Effect.forEach(
        files,
        (file) => Effect.forEach(scripts, runOn(file), { concurrency: 1 }),
        { concurrency: 1 },
      );
      return [
        ...pipe(files, Arr.flatMap(problemIn)),
        ...natives.findings,
        ...pipe(scripted, Arr.flatten, Arr.flatten),
      ];
    });

/** @internal */
export const lint = (
  call: LintCall,
): Effect.Effect<{ readonly findings: readonly Finding[] }, ToolError, ToolServices> =>
  Effect.gen(function* lintAll() {
    const readers = pipe(
      call.groups,
      Arr.flatMap(({ rules }) => pipe(rules, Arr.filter(isScript), Arr.filter(readsOthers))),
    );
    const listed = yield* Arr.match(readers, {
      onEmpty: () => Effect.succeed<readonly string[]>([]),
      onNonEmpty: () => listedFiles(call),
    });
    const found = yield* Effect.forEach(call.groups, lintGroup(call.root, listed), {
      concurrency: 1,
    });
    return { findings: Arr.flatten(found) };
  });
