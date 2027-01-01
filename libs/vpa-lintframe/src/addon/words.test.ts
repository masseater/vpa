import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Effect, Option, Record as Rec, String as Str, pipe } from "effect";
import { array, constantFrom, record } from "fast-check";

import { aligned, fieldsOf, spanText, stringWords, wordBytes, wordsOf } from "./words.ts";

/** @hime5 vpa-lintframe.test.words.plan */
interface Plan {
  readonly encoding: string;
  readonly shift: number;
  readonly texts: readonly string[];
}

/** @hime5 vpa-lintframe.test.words.encoding */
interface Encoding {
  readonly unit: number;
  readonly encode: (text: string) => Uint8Array;
}

/** @hime5 vpa-lintframe.test.words.runs */
const RUNS = 100;

/** @hime5 vpa-lintframe.test.words.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [RUNS];

/** @hime5 vpa-lintframe.test.words.most-texts */
const MOST_TEXTS = 4;

/** @hime5 vpa-lintframe.test.words.start */
const START = 0;

/** @hime5 vpa-lintframe.test.words.header */
const HEADER = 1;

/** @hime5 vpa-lintframe.test.words.fields */
const FIELDS = { count: 0 };

/** @hime5 vpa-lintframe.test.words.two-bytes */
const TWO_BYTES = 2;

/** @hime5 vpa-lintframe.test.words.shifts */
const SHIFTS = [START, TWO_BYTES];

/** @hime5 vpa-lintframe.test.words.byte-order-mark */
const BYTE_ORDER_MARK = "\uFEFF";

/** @hime5 vpa-lintframe.test.words.marked */
const MARKED = `${BYTE_ORDER_MARK}on: push`;

/** @hime5 vpa-lintframe.test.words.texts */
const TEXTS = ["", "a", "é漢", "😀 a", MARKED, `a${BYTE_ORDER_MARK}`];

/** @hime5 vpa-lintframe.test.words.law */
const LAW = "a text comes back as Rust wrote it";

/** @hime5 vpa-lintframe.test.words.read */
const READ = "read";

/** @hime5 vpa-lintframe.test.words.marked-first */
const MARKED_FIRST = "a text that begins with a byte order mark";

/** @hime5 vpa-lintframe.test.words.unaligned */
const UNALIGNED = "a buffer that does not begin at a word";

/** @hime5 vpa-lintframe.test.words.encodings */
const ENCODINGS: Readonly<Record<string, Encoding>> = {
  utf8: { unit: 1, encode: (text) => Buffer.from(text, "utf8") },
  "utf-16le": { unit: TWO_BYTES, encode: (text) => Buffer.from(text, "utf16le") },
};

/** @hime5 vpa-lintframe.test.words.plan-arb */
const planArb = record({
  encoding: constantFrom(...Rec.keys(ENCODINGS)),
  shift: constantFrom(...SHIFTS),
  texts: array(constantFrom(...TEXTS), { maxLength: MOST_TEXTS }),
});

const joined = (parts: readonly Uint8Array[]): Uint8Array =>
  Uint8Array.from(
    pipe(
      parts,
      Arr.flatMap((part) => Arr.fromIterable(part)),
    ),
  );

const writtenAs = ({ shift, texts }: Plan, { unit, encode }: Encoding): Uint8Array => {
  const encoded = pipe(texts, Arr.map(encode));
  const spans = pipe(
    encoded,
    Arr.flatMap((bytes, index) => {
      const before = pipe(encoded, Arr.take(index), joined);
      return [before.length / unit, bytes.length / unit];
    }),
  );
  const head = new Uint8Array(Uint32Array.from([texts.length, ...spans]).buffer);
  return joined([new Uint8Array(shift), head, ...encoded]);
};

const readBack = (plan: Plan): readonly string[] =>
  pipe(
    Rec.get(ENCODINGS, plan.encoding),
    Option.map((encoding) => {
      const buffer = aligned(writtenAs(plan, encoding).subarray(plan.shift));
      const { count } = fieldsOf(wordsOf(buffer)(START, HEADER))(FIELDS);
      const length = HEADER + count * stringWords();
      const blob = buffer.subarray(length * wordBytes());
      const textAt = spanText(wordsOf(buffer)(START, length))(blob, plan.encoding)(
        HEADER,
        encoding.unit,
      );
      const read = (): readonly string[] =>
        pipe(
          plan.texts,
          Arr.map((_text, index) => textAt(index)),
        );
      const once = read();
      buffer.fill(START);
      return [...once, ...read()];
    }),
    Option.getOrElse((): readonly string[] => []),
  );

const reached = ({ shift, texts }: Plan): readonly string[] => {
  const isMarked = pipe(texts, Arr.some(Str.startsWith(BYTE_ORDER_MARK)));
  return pipe(
    [
      [MARKED_FIRST, isMarked],
      [UNALIGNED, shift !== START],
    ] as const,
    Arr.filter(([, isReached]) => isReached),
    Arr.map(([state]) => state),
  );
};

oracleProperty({
  id: "vpa-lintframe.addon.span-text",
  owns: [
    "src/addon/words.ts#spanText",
    "src/addon/words.ts#aligned",
    "src/addon/words.ts#wordsOf",
    "src/addon/words.ts#fieldsOf",
  ],
  law: {
    statement:
      "Each text that an addon wrote into its buffer, as UTF-8 or as UTF-16 with a table of offsets and lengths, is read back character for character, a leading U+FEFF included. A text is decoded on the first read only, so a later read gives it again even when the buffer holds something else by then.",
    authority: "libs/vpa-lintframe/skills/write-linter/SKILL.md, The addon of the linter itself",
    limits: "At most four texts, and buffers that begin at a word or two bytes after one.",
  },
  histories: {
    arbitrary: planArb,
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
    states: [MARKED_FIRST, UNALIGNED],
    constructed: pipe(
      Rec.keys(ENCODINGS),
      Arr.map((encoding) => ({
        name: `${MARKED_FIRST}, in ${encoding}`,
        enters: [MARKED_FIRST, UNALIGNED],
        build: (generated: Plan): Plan => ({
          encoding,
          shift: TWO_BYTES,
          texts: [MARKED, ...Arr.take(generated.texts, TWO_BYTES)],
        }),
      })),
    ),
  },
  reached,
  model: ({ texts }) => [...texts, ...texts],
  driver: (plan, observe) =>
    Effect.sync(() => readBack(plan)).pipe(
      Effect.catchCause((cause) => Effect.succeed([String(cause)])),
      Effect.flatMap((texts) =>
        Effect.sync(() => {
          observe(READ, texts);
        }),
      ),
      Effect.runPromise,
    ),
  check: (_plan, observations, expected) =>
    differs(
      READ,
      LAW,
      pipe(
        observations,
        Arr.map(({ value }) => value),
        Arr.head,
        Option.getOrElse(() => "nothing observed"),
      ),
      expected,
    ) ?? pass,
  calibrations: [
    {
      name: "loses the byte order mark",
      law: LAW,
      history: { constructed: `${MARKED_FIRST}, in utf8` },
      corrupt: (observations): readonly Observation[] =>
        pipe(
          observations,
          Arr.map(({ checkpoint }) => ({ checkpoint, value: ["on: push"] })),
        ),
    },
  ],
});
