import { Array as Arr, Predicate, String as Str, pipe } from "effect";

import type { KindTable } from "./kinds.ts";

export interface TreeLanguage<Table extends KindTable = KindTable> {
  readonly native: string;
  readonly name: string;
  readonly extensions: readonly string[];
  readonly kinds?: Table;
}

export const nativeLanguage = <const Table extends KindTable>(
  language: TreeLanguage<Table>,
): TreeLanguage<Table> => language;

/** @internal */
export const languageKey = ({ native, name }: TreeLanguage): string => `${native}#${name}`;

/** @internal */
export const readsPath =
  (extensions: readonly string[]) =>
  (path: string): boolean =>
    pipe(
      extensions,
      Arr.some((extension) => pipe(path, Str.endsWith(`.${extension}`))),
    );

/** @internal */
export const extensionsOf = (rule: unknown): readonly string[] => {
  if (
    Predicate.hasProperty(rule, "meta") &&
    Predicate.hasProperty(rule.meta, "extensions") &&
    Arr.isArray(rule.meta.extensions)
  ) {
    return pipe(rule.meta.extensions, Arr.filter(Predicate.isString));
  }
  return [];
};

/** @hime5 vpa-lintframe.languages.reading-trees */
interface ReadingTrees {
  readonly languages: readonly TreeLanguage[];
}

const readsTrees = Predicate.compose(
  Predicate.hasProperty("languages"),
  (rule): rule is ReadingTrees => Arr.isArray(rule.languages),
);

/** @internal */
export const languagesOf = (rule: unknown): readonly TreeLanguage[] => {
  if (readsTrees(rule)) {
    return rule.languages;
  }
  return [];
};
