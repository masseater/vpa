import type { installAll, mergeOutcomes } from "@r_masseater/vpa";
import type { TextlintMessage } from "@textlint/kernel";
import { Array as Arr, Effect, FileSystem, Option, Path, pipe } from "effect";

import { lintMarkdown } from "./lint-markdown.ts";
import type { KernelOptions } from "./lint-markdown.ts";
import type { Settings } from "./settings.ts";
import { unusedIn } from "./unused-directives.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type ToolError = Effect.Error<typeof installAll>;

/**
 * @hime5 vpa-textlint.text-file.linter
 * @internal
 */
export interface Linter {
  readonly root: string;
  readonly options: KernelOptions;
  readonly reportUnusedDirectives: Settings["reportUnusedDirectives"];
}

const strictly = Option.liftThrowable((bytes: Uint8Array) =>
  new TextDecoder("utf-8", { fatal: true }).decode(bytes),
);

const notUtf8 = (file: string): Finding => ({
  rule: "not-utf-8",
  file,
  message: "This file is not UTF-8, so no rule could read it. Convert it to UTF-8.",
});

const findingOf =
  (file: string) =>
  ({ ruleId, loc: { start }, message, fix }: TextlintMessage): Finding => ({
    rule: ruleId,
    file,
    line: start.line,
    column: start.column,
    message,
    fix: pipe(
      Option.fromUndefinedOr(fix),
      Option.map(({ range, text }) => ({ range, text })),
      Option.getOrUndefined,
    ),
  });

const unusedOf = (
  { reportUnusedDirectives }: Linter,
  raised: Parameters<typeof unusedIn>[0],
): readonly Finding[] => {
  if (reportUnusedDirectives !== true) {
    return [];
  }
  return unusedIn(raised);
};

/** @internal */
export const lintFile =
  (linter: Linter) =>
  (file: string): Effect.Effect<readonly Finding[], ToolError, FileSystem.FileSystem | Path.Path> =>
    Effect.gen(function* lint() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const filePath = path.join(linter.root, file);
      const decoded = yield* fs.readFile(filePath).pipe(Effect.map(strictly));
      if (Option.isNone(decoded)) {
        return [notUtf8(file)];
      }
      const { value: text } = decoded;
      const { shown, raised } = yield* lintMarkdown(linter.options, { filePath, text });
      return [
        ...pipe(shown, Arr.map(findingOf(file))),
        ...unusedOf(linter, { file, text, messages: raised }),
      ];
    });
