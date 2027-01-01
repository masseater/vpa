import { Array as Arr, pipe } from "effect";

import type { ListedRule } from "#/define-tool/index.ts";

const linesOf = ({ id, description, files, count }: ListedRule): readonly string[] => [
  `  ${id}`,
  `    ${description}`,
  `    ${Arr.join(files, ", ")} の ${String(count)} ファイル`,
];

/** @internal */
export const listRules = (name: string, rules: readonly ListedRule[]): string => {
  const lines = pipe(rules, Arr.flatMap(linesOf));
  const count = Arr.length(rules);
  return Arr.join([`${name}: ${String(count)} 個のルールが有効`, ...lines], "\n");
};
