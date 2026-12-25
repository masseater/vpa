import { selects } from "@r_masseater/quinvaro/glob";
import { Array as Arr, Option, Record as Rec, String as Str, pipe } from "effect";

import { foldRules } from "./fold.ts";
import type { Folded } from "./fold.ts";
import type { Plugin, RuleOptions } from "./settings.ts";

/** @stability experimental */
export interface ActiveRule<Rule> {
  readonly id: string;
  readonly rule: Rule;
  readonly options: RuleOptions;
}

/** @internal */
export type Plugins<Rule> = Readonly<Record<string, Plugin<Rule>>>;

/** @hime5 vpa-lintframe.active.separator */
const SEPARATOR = "/";

/** @hime5 vpa-lintframe.active.start */
const START = 0;

/** @hime5 vpa-lintframe.active.after-separator */
const AFTER_SEPARATOR = 1;

/** @internal */
export const ruleOf =
  <Rule>(plugins: Plugins<Rule>) =>
  (id: string): Option.Option<Rule> =>
    pipe(
      Str.indexOf(SEPARATOR)(id),
      Option.flatMap((at) =>
        pipe(
          Rec.get(plugins, Str.slice(START, at)(id)),
          Option.flatMap((plugin) => Rec.get(plugin.rules, Str.slice(at + AFTER_SEPARATOR)(id))),
        ),
      ),
    );

/** @internal */
export const writtenIds = <Rule, Own>(folded: Folded<Rule, Own>): readonly string[] =>
  pipe(
    folded.overrides,
    Arr.flatMap(({ rules }) => Rec.keys(rules)),
    Arr.prependAll(Rec.keys(folded.rules)),
    Arr.dedupe,
  );

/** @internal */
export const enabledIds = <Rule, Own>(folded: Folded<Rule, Own>): readonly string[] => {
  const overridden = pipe(
    folded.overrides,
    Arr.flatMap(({ rules }) => Rec.toEntries(rules)),
    Arr.filter(([, entry]) => entry !== "off"),
    Arr.map(([id]) => id),
  );
  return pipe(
    folded.rules,
    Rec.filter(({ isOn }) => isOn),
    Rec.keys,
    Arr.appendAll(overridden),
    Arr.dedupe,
  );
};

/** @internal */
export const activeRules = <Rule, Own>(
  folded: Folded<Rule, Own>,
  plugins: Plugins<Rule>,
): ((path: string) => readonly ActiveRule<Rule>[]) => {
  const ruleIn = ruleOf(plugins);
  const overrides = pipe(
    folded.overrides,
    Arr.map(({ files, rules }) => ({ covers: selects(files), rules })),
  );
  const rulesUnder = (covering: readonly boolean[]): readonly ActiveRule<Rule>[] =>
    pipe(
      overrides,
      Arr.filter((_override, index) => covering[index] === true),
      Arr.map(({ rules }) => rules),
      (layers) => foldRules(folded.rules, layers),
      Rec.filter(({ isOn }) => isOn),
      Rec.toEntries,
      Arr.map(([id, { options }]) =>
        pipe(
          ruleIn(id),
          Option.map((rule): ActiveRule<Rule> => ({ id, rule, options })),
        ),
      ),
      Arr.getSomes,
      Arr.sortWith(({ id }) => id, Str.Order),
    );
  const known = new Map<string, readonly ActiveRule<Rule>[]>();
  return (path) => {
    const covering = pipe(
      overrides,
      Arr.map(({ covers }) => covers(path)),
    );
    return known.getOrInsertComputed(String(covering), () => rulesUnder(covering));
  };
};
