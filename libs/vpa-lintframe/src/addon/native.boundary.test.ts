import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import {
  Array as Arr,
  Effect,
  Match,
  Option,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";
import { array, assert, constantFrom, property, record } from "fast-check";

import { loadNativePlugin } from "./native.ts";
import type { NativeAddon } from "./native.ts";

/** @hime5 vpa-lintframe.test.native.plugin */
interface Plugin {
  readonly name: string;
  readonly url: string;
}

/** @hime5 vpa-lintframe.test.native.plugins */
const PLUGINS: readonly Plugin[] = [
  { name: "Rust", url: new URL("../../test-plugin/Cargo.toml", import.meta.url).href },
  { name: "Blood", url: new URL("../../test-plugin-blood/package.blood", import.meta.url).href },
];

/** @hime5 vpa-lintframe.test.native.pieces */
const PIECES = [
  "a",
  " ",
  "é",
  "漢",
  "😀",
  "\r\n",
  "\n",
  "\t",
  '"',
  "\\",
  "\u0001",
  "\uFEFF",
  "TODO",
  "の",
];

/** @hime5 vpa-lintframe.test.native.call */
interface Call {
  readonly name: string;
  readonly options: { readonly word?: string };
}

/** @hime5 vpa-lintframe.test.native.calls */
const CALLS: readonly Call[] = [
  { name: "no-todo", options: {} },
  { name: "no-todo", options: { word: "の" } },
  { name: "no-todo", options: { word: "😀" } },
  { name: "sees-siblings", options: {} },
];

/** @hime5 vpa-lintframe.test.native.file */
interface File {
  readonly path: string;
  readonly text: string;
}

/** @hime5 vpa-lintframe.test.native.default-word */
const DEFAULT_WORD = "TODO";

/** @hime5 vpa-lintframe.test.native.byte-order-mark */
const BYTE_ORDER_MARK = "\uFEFF";

/** @hime5 vpa-lintframe.test.native.most-pieces */
const MOST_PIECES = 80;

/** @hime5 vpa-lintframe.test.native.most-files */
const MOST_FILES = 4;

/** @hime5 vpa-lintframe.test.native.runs */
const RUNS = 300;

/** @hime5 vpa-lintframe.test.native.timeout */
const TIMEOUT = 600_000;

/** @hime5 vpa-lintframe.test.native.json */
const JsonSchema = Schema.fromJsonString(Schema.Unknown);

/** @hime5 vpa-lintframe.test.native.text-arb */
const textArb = array(constantFrom(...PIECES), { maxLength: MOST_PIECES }).map(Arr.join(""));

/** @hime5 vpa-lintframe.test.native.case-arb */
const caseArb = record({
  texts: array(textArb, { maxLength: MOST_FILES }),
  calls: array(constantFrom(...CALLS), { maxLength: MOST_FILES }),
});

const addonOf = (
  url: string,
): Effect.Effect<NativeAddon, never, Effect.Services<ReturnType<typeof loadNativePlugin>>> =>
  loadNativePlugin(url).pipe(
    Effect.flatMap(({ rules }) =>
      pipe(
        Rec.values(rules),
        Arr.head,
        Option.map(({ native }) => native.addon),
        Effect.fromOption,
      ),
    ),
    Effect.orDie,
  );

const jsonOf = Schema.encodeUnknownOption(JsonSchema);

const answerOf = Schema.decodeUnknownOption(JsonSchema);

const unitsBefore = (text: string, at: number): number =>
  at - Number(Str.startsWith(BYTE_ORDER_MARK)(Str.takeLeft(at)(text)));

const foundIn =
  (word: string) =>
  (file: File): readonly unknown[] =>
    pipe(
      Str.indexOf(word)(file.text),
      Option.match({
        onNone: () => [],
        onSome: (at) => [
          {
            file: file.path,
            message: `${word} is left`,
            fix: {
              start: unitsBefore(file.text, at),
              end: unitsBefore(file.text, at + word.length),
              text: "DONE",
            },
          },
        ],
      }),
    );

const expected =
  (files: readonly File[]) =>
  ({ name, options }: Call): readonly unknown[] =>
    Match.value(name).pipe(
      Match.when("no-todo", () => pipe(files, Arr.flatMap(foundIn(options.word ?? DEFAULT_WORD)))),
      Match.orElse(() => []),
    );

const answersAsCounted = ({
  url,
}: Plugin): Effect.Effect<void, never, Effect.Services<ReturnType<typeof loadNativePlugin>>> =>
  Effect.gen(function* matchesModel() {
    const addon = yield* addonOf(url);
    assert(
      property(caseArb, ({ texts, calls }) => {
        const files = pipe(
          texts,
          Arr.map((text, index) => ({ path: `${String(index)}.md`, text })),
        );
        const wanted = pipe(calls, Arr.map(expected(files)));
        return pipe(
          jsonOf({ root: "/r", files, read: {} }),
          Option.product(jsonOf(calls)),
          Option.flatMap(([given, asked]) =>
            answerOf(addon.check(new TextEncoder().encode(given), asked)),
          ),
          Option.match({
            onNone: () => false,
            onSome: (answer) => {
              deepStrictEqual(answer, wanted);
              return true;
            },
          }),
        );
      }),
      { numRuns: RUNS },
    );
  });

layer(fixtureLayer, { excludeTestServices: true })("a rule written in Rust or Blood", (it) => {
  it.effect.each(PLUGINS)(
    "finds a word at the UTF-16 range that JavaScript counts in $name",
    answersAsCounted,
    { timeout: TIMEOUT },
  );
});
