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

import { extensionsOf, readsPath } from "#/languages/index.ts";
import { foldRules } from "#/settings/index.ts";
import type { Folded, FoldedRules, Plugin, RuleOptions } from "#/settings/index.ts";

import type { OptionsOf } from "./options.ts";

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
export const rulesIn = <Rule>(plugins: Plugins<Rule>): readonly Rule[] =>
  pipe(
    Rec.values(plugins),
    Arr.flatMap(({ rules }) => Rec.values(rules)),
  );

/** @hime5 vpa-lintframe.active.every-file */
const EVERY_FILE = "";

const readByName = (rule: unknown): string => Arr.join(extensionsOf(rule), " ");

const readingOf = (plugins: Plugins<unknown>): ((path: string) => ReadonlySet<string>) => {
  const kinds = pipe(
    rulesIn(plugins),
    Arr.map(readByName),
    Arr.filter(Str.isNonEmpty),
    Arr.dedupe,
    Arr.map((name) => ({ name, reads: readsPath(Str.split(name, " ")) })),
  );
  return (path) =>
    new Set([
      EVERY_FILE,
      ...pipe(
        kinds,
        Arr.filter(({ reads }) => reads(path)),
        Arr.map(({ name }) => name),
      ),
    ]);
};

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
  const rulesUnder = (
    covering: readonly boolean[],
    reading: ReadonlySet<string>,
  ): RulesFor<Rule> => {
    const isRead = (rule: Rule): boolean => reading.has(readByName(rule));
    const layers = pipe(
      overrides,
      Arr.filter((_override, index) => covering[index] === true),
      Arr.map(({ rules }) => rules),
    );
    const on = pipe(
      onAmong(foldRules(folded.rules, layers)),
      Arr.filter(([id]) => pipe(ruleIn(id), Option.exists(isRead))),
    );
    return { written: Formatter.format(on), rules: pipe(on, Arr.map(activeAs), Arr.getSomes) };
  };
  const readingAt = readingOf(plugins);
  const known = new Map<string, RulesFor<Rule>>();
  return (path) => {
    const covering = pipe(
      overrides,
      Arr.map(({ covers }) => covers(path)),
    );
    const reading = readingAt(path);
    const key = `${String(covering)} ${Arr.join(reading, ",")}`;
    return known.getOrInsertComputed(key, () => rulesUnder(covering, reading));
  };
};
