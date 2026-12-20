import type { Finding, ToolError, ToolServices } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Path,
  Predicate,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { checkNative, encodeInput, isNativeRule } from "#/addon/index.ts";
import { defineLinter } from "#/index.ts";
import type { ActiveRule, LintCall, LintGroup, NativeRule, RuleMeta } from "#/index.ts";

/**
 * @hime5 vpa-lintframe.test.words.word-rule
 * @internal
 */
export interface WordRule extends RuleMeta {
  readonly word: string;
}

/** @hime5 vpa-lintframe.test.words.own */
const OwnSchema = Schema.Struct({ marker: Schema.optionalKey(Schema.String) });

/** @hime5 vpa-lintframe.test.words.own-settings */
type Own = typeof OwnSchema.Type;

/**
 * @hime5 vpa-lintframe.test.words.linted
 * @internal
 */
export const linted: string[] = [];

/** @hime5 vpa-lintframe.test.words.text-file */
interface TextFile {
  readonly path: string;
  readonly text: string;
}

const wordOf = ({ rule, options }: ActiveRule<WordRule>): string => {
  const given = options["word"];
  if (Predicate.isString(given)) {
    return given;
  }
  return rule.word;
};

const wordFindings =
  (files: readonly TextFile[]) =>
  (active: ActiveRule<WordRule>): readonly Finding[] =>
    pipe(
      files,
      Arr.filter(({ text }) => Str.includes(wordOf(active))(text)),
      Arr.map(({ path }) => ({
        rule: active.id,
        file: path,
        message: `${wordOf(active)} is left`,
      })),
    );

const nativeFindings =
  (call: LintCall<WordRule | NativeRule, Own>, files: readonly TextFile[]) =>
  (active: ActiveRule<NativeRule>): Effect.Effect<readonly Finding[], ToolError> =>
    encodeInput({ root: call.root, files, read: call.settings }).pipe(
      Effect.flatMap((input) => checkNative(input)(active)),
    );

const isNative = (active: ActiveRule<WordRule | NativeRule>): active is ActiveRule<NativeRule> =>
  isNativeRule(active.rule);

const isWord = (active: ActiveRule<WordRule | NativeRule>): active is ActiveRule<WordRule> =>
  !isNativeRule(active.rule);

const lintGroup =
  (call: LintCall<WordRule | NativeRule, Own>) =>
  (
    group: LintGroup<WordRule | NativeRule>,
  ): Effect.Effect<readonly Finding[], ToolError, ToolServices> =>
    Effect.gen(function* lintFiles() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      linted.push(...group.files);
      const files = yield* Effect.forEach(
        group.files,
        (file) =>
          fs
            .readFileString(path.join(call.root, file))
            .pipe(Effect.map((text): TextFile => ({ path: file, text }))),
        { concurrency: "unbounded" },
      ).pipe(Effect.orDie);
      const native = yield* Effect.forEach(
        pipe(group.rules, Arr.filter(isNative)),
        nativeFindings(call, files),
        { concurrency: 1 },
      );
      const words = pipe(group.rules, Arr.filter(isWord), Arr.flatMap(wordFindings(files)));
      return [...Arr.flatten(native), ...words];
    });

const lint = (
  call: LintCall<WordRule | NativeRule, Own>,
): Effect.Effect<readonly Finding[], ToolError, ToolServices> =>
  Effect.forEach(call.groups, lintGroup(call), { concurrency: 1 }).pipe(Effect.map(Arr.flatten));

/**
 * @hime5 vpa-lintframe.test.words.words
 * @internal
 */
export const words = defineLinter<WordRule, typeof OwnSchema.fields>({
  files: ["**/*.md"],
  scope: "file",
  settings: OwnSchema,
  lint,
});

/**
 * @hime5 vpa-lintframe.test.words.whole
 * @internal
 */
export const whole = defineLinter<WordRule, typeof OwnSchema.fields>({
  files: ["**/*.md"],
  scope: "repository",
  settings: OwnSchema,
  lint,
});

/**
 * @hime5 vpa-lintframe.test.words.plugin
 * @internal
 */
export const plugin = words.definePlugin({
  rules: {
    todo: words.defineRule({ meta: { description: "Leaves no TODO" }, word: "TODO" }),
    sibling: words.defineRule({
      meta: { description: "Reads other files", readsOtherFiles: true },
      word: "TODO",
    }),
  },
});
