import { selects } from "@r_masseater/quinvaro/glob";
import {
  Array as Arr,
  Formatter,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

import { foldRules } from "./fold.ts";
import type { Folded, FoldedRules } from "./fold.ts";
import type { OptionsOf } from "./options.ts";
import type { Plugin, RuleOptions } from "./settings.ts";

/** @stability experimental */
export interface ActiveRule<Rule> {
  readonly id: string;
  readonly rule: Rule;
  readonly options: never;
}

/** @internal */
export type Plugins<Rule> = Readonly<Record<string, Plugin<Rule>>>;

/** @internal */
export interface RulesFor<Rule> {
  readonly rules: readonly ActiveRule<Rule>[];
  readonly written: string;
}

/** @internal */
export interface ActiveSource<Rule> {
  readonly folded: Folded;
  readonly plugins: Plugins<Rule>;
  readonly optionsOf: OptionsOf;
}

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
export const enabledIds = (folded: Folded): readonly string[] => {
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

const onAmong = (rules: FoldedRules): readonly (readonly [string, RuleOptions])[] =>
  pipe(
    rules,
    Rec.filter(({ isOn }) => isOn),
    Rec.toEntries,
    Arr.map(([id, { options }]) => [id, options] as const),
    Arr.sortWith(([id]) => id, Str.Order),
  );

const isReadByItsRule = (options: RuleOptions): options is never => Predicate.isObject(options);

/** @internal */
export const activeRules = <Rule>({
  folded,
  plugins,
  optionsOf,
}: ActiveSource<Rule>): ((path: string) => RulesFor<Rule>) => {
  const ruleIn = ruleOf(plugins);
  const overrides = pipe(
    folded.overrides,
    Arr.map(({ files, rules }) => ({ covers: selects(files), rules })),
  );
  const activeAs = ([id, written]: readonly [string, RuleOptions]): Option.Option<
    ActiveRule<Rule>
  > => {
    const options = Option.liftPredicate(optionsOf(id, written), isReadByItsRule);
    return pipe(
      Option.all([ruleIn(id), options]),
      Option.map(([rule, read]) => ({ id, rule, options: read })),
    );
  };
  const rulesUnder = (covering: readonly boolean[]): RulesFor<Rule> => {
    const layers = pipe(
      overrides,
      Arr.filter((_override, index) => covering[index] === true),
      Arr.map(({ rules }) => rules),
    );
    const on = onAmong(foldRules(folded.rules, layers));
    return { written: Formatter.format(on), rules: pipe(on, Arr.map(activeAs), Arr.getSomes) };
  };
  const known = new Map<string, RulesFor<Rule>>();
  return (path) => {
    const covering = pipe(
      overrides,
      Arr.map(({ covers }) => covers(path)),
    );
    return known.getOrInsertComputed(String(covering), () => rulesUnder(covering));
  };
};
