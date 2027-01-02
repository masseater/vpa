import { Option, Record as Rec, pipe } from "effect";

/** @hime5 vpa-lintframe.addon.words.word */
const WORD = 4;

/** @hime5 vpa-lintframe.addon.words.string-words */
const STRING_WORDS = 2;

/** @hime5 vpa-lintframe.addon.words.absent-word */
const ABSENT_WORD = 0;

/** @hime5 vpa-lintframe.addon.words.aligned */
const ALIGNED = 0;

/** @hime5 vpa-lintframe.addon.words.length */
const LENGTH = 1;

/** @stability experimental */
export const wordBytes = (): number => WORD;

/** @stability experimental */
export const stringWords = (): number => STRING_WORDS;

export const aligned = (buffer: Uint8Array): Uint8Array =>
  Option.match(
    Option.liftPredicate(buffer, ({ byteOffset }) => byteOffset % WORD === ALIGNED),
    {
      onNone: () => Uint8Array.from(buffer),
      onSome: (value) => value,
    },
  );

export const wordAt =
  (words: Uint32Array) =>
  (index: number): number =>
    words[index] ?? ABSENT_WORD;

export const fieldsOf =
  (header: Uint32Array) =>
  <Name extends string>(fields: Readonly<Record<Name, number>>): Readonly<Record<Name, number>> =>
    pipe(
      fields,
      Rec.map((index) => wordAt(header)(index)),
    );

export const wordsOf =
  (buffer: Uint8Array) =>
  (at: number, count: number): Uint32Array =>
    new Uint32Array(buffer.buffer, buffer.byteOffset + at * WORD, count);

export const spanText =
  (words: Uint32Array) =>
  (blob: Uint8Array, encoding: string) =>
  (spansAt: number, unit: number): ((index: number) => string) => {
    const decoder = new TextDecoder(encoding, { ignoreBOM: true });
    const cache = new Map<number, string>();
    const read = (index: number): string => {
      const at = spansAt + index * STRING_WORDS;
      const offset = wordAt(words)(at) * unit;
      const value = decoder.decode(
        blob.subarray(offset, offset + wordAt(words)(at + LENGTH) * unit),
      );
      cache.set(index, value);
      return value;
    };
    return (index) => Option.getOrElse(Option.fromNullishOr(cache.get(index)), () => read(index));
  };
