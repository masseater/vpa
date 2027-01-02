import { Array as Arr, Predicate, pipe } from "effect";

import { languageKey } from "#/languages/index.ts";
import type { KindTable, TreeLanguage } from "#/languages/index.ts";

import type { Document } from "./document.ts";

export type ReadAs<Table extends KindTable> = (document: unknown) => document is Document<Table>;

export const readAs = <Table extends KindTable>(
  languages: readonly TreeLanguage<Table>[],
): ReadAs<Table> => {
  const keys = new Set(pipe(languages, Arr.map(languageKey)));
  return (document): document is Document<Table> =>
    Predicate.hasProperty(document, "key") &&
    Predicate.isString(document.key) &&
    keys.has(document.key);
};
