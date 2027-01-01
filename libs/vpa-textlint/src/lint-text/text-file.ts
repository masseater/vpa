import { attempt } from "@r_masseater/vpa";
import { TextlintKernel } from "@textlint/kernel";
import type { TextlintKernelDescriptor, TextlintMessage } from "@textlint/kernel";
import { Array as Arr, Effect, FileSystem, Option, Path, Predicate, pipe } from "effect";

import type { Finding, ToolError } from "#/tool-types.ts";

import { watching } from "./watched-plugin.ts";
import type { Watching } from "./watched-plugin.ts";

type Plugin = NonNullable<ReturnType<TextlintKernelDescriptor["findPluginDescriptorWithExt"]>>;

/** @hime5 vpa-textlint.text-file.files */
type Files = FileSystem.FileSystem | Path.Path;

/** @hime5 vpa-textlint.text-file.findings */
type Findings = readonly Finding[];

/**
 * @hime5 vpa-textlint.text-file.linter
 * @internal
 */
export interface Linter {
  readonly root: string;
  readonly descriptor: TextlintKernelDescriptor;
  readonly options: ReturnType<TextlintKernelDescriptor["toKernelOptions"]>;
}

/** @hime5 vpa-textlint.text-file.document */
interface Document {
  readonly file: string;
  readonly text: string;
  readonly isUtf8: boolean;
}

const refused = (file: string, rule: string, message: string): Findings => [
  { rule, file, message },
];

const strictly = Option.liftThrowable((bytes: Uint8Array) =>
  new TextDecoder("utf-8", { fatal: true }).decode(bytes),
);

const documentOf = (file: string, bytes: Uint8Array): Document => {
  const text = strictly(bytes);
  return {
    file,
    text: Option.getOrElse(text, () => new TextDecoder().decode(bytes)),
    isUtf8: Option.isSome(text),
  };
};

const findingOf =
  (file: string, canFix: boolean) =>
  ({ ruleId, loc, message, fix }: TextlintMessage): Finding => ({
    rule: ruleId,
    file,
    line: loc.start.line,
    column: loc.start.column,
    message,
    fix: pipe(
      Option.fromUndefinedOr(fix),
      Option.filter(() => canFix),
      Option.map(({ range: [start, end], text }) => ({ start, end, text })),
      Option.getOrUndefined,
    ),
  });

const findingsOf = (
  { file, text, isUtf8 }: Document,
  { sources }: Watching,
  shown: readonly TextlintMessage[],
): Findings => {
  const isOwnText = Arr.contains(sources, text);
  if (isOwnText && !isUtf8) {
    return refused(
      file,
      "not-utf-8",
      "This file is not UTF-8, so no rule could read it. Convert it to UTF-8.",
    );
  }
  return pipe(shown, Arr.map(findingOf(file, isOwnText)));
};

const lintWith = (
  { root, options }: Linter,
  plugin: Plugin,
  file: string,
): Effect.Effect<Findings, ToolError, Files> =>
  Effect.gen(function* lint() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const target = path.join(root, file);
    const document = yield* fs
      .readFile(target)
      .pipe(Effect.map((bytes) => documentOf(file, bytes)));
    const ext = path.extname(file);
    const watched = watching(plugin, ext);
    const { messages } = yield* attempt("textlint")(() =>
      new TextlintKernel().lintText(document.text, {
        ...options,
        ext,
        filePath: target,
        plugins: [watched.plugin],
        filterRules: [...(options.filterRules ?? []), watched.filterRule],
      }),
    );
    return findingsOf(document, watched, messages);
  });

/** @internal */
export const lintFile =
  (linter: Linter) =>
  (file: string): Effect.Effect<Findings, ToolError, Files> =>
    Effect.gen(function* lint() {
      const path = yield* Path.Path;
      const plugin = linter.descriptor.findPluginDescriptorWithExt(path.extname(file));
      if (Predicate.isUndefined(plugin)) {
        const extensions = Arr.join(linter.descriptor.availableExtensions, ", ");
        return refused(
          file,
          "no-plugin",
          `No textlint plugin reads this file, so no rule ran on it. The plugins read ${extensions}.`,
        );
      }
      return yield* lintWith(linter, plugin, file);
    });
