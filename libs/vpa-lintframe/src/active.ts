import { selects } from "@r_masseater/quinvaro/glob";
import { Array as Arr, Match, Option, Order, Record as Rec, String as Str, pipe } from "effect";

import { foldedRules } from "./fold.ts";
import type { Folded } from "./fold.ts";
import type { Plugin, RuleEntry, RuleOptions } from "./settings.ts";

/**
 * @hime5 vpa-lintframe.active.active-rule
 * @stability experimental
 */
export interface ActiveRule<Rule> {
  readonly id: string;
  readonly rule: Rule;
  readonly options: RuleOptions;
}

/**
 * @hime5 vpa-lintframe.active.plugins
 * @internal
 */
export type Plugins<Rule> = Readonly<Record<string, Plugin<Rule>>>;

/** @hime5 vpa-lintframe.active.separator */
const SEPARATOR = "/";

/** @hime5 vpa-lintframe.active.no-options */
const NO_OPTIONS: RuleOptions = {};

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
    Arr.map((override) => override.rules),
    Arr.prepend(folded.rules),
    Arr.flatMap(Rec.keys),
    Arr.dedupe,
  );

const optionsOf = (entry: RuleEntry): Option.Option<RuleOptions> =>
  Match.value(entry).pipe(
    Match.when("off", () => Option.none()),
    Match.when("error", () => Option.some(NO_OPTIONS)),
    Match.orElse(([, options]) => Option.some(options)),
  );

const byId: Order.Order<ActiveRule<unknown>> = Order.mapInput(
  Order.String,
  ({ id }: ActiveRule<unknown>) => id,
);

/** @internal */
export const activeRules =
  <Rule, Own>(folded: Folded<Rule, Own>, plugins: Plugins<Rule>) =>
  (path: string): readonly ActiveRule<Rule>[] =>
    pipe(
      folded.overrides,
      Arr.filter((override) => selects(override.files)(path)),
      Arr.map((override) => override.rules),
      Arr.prepend(folded.rules),
      foldedRules,
      Rec.toEntries,
      Arr.map(([id, entry]) =>
        pipe(
          Option.all({ rule: ruleOf(plugins)(id), options: optionsOf(entry) }),
          Option.map(({ rule, options }): ActiveRule<Rule> => ({ id, rule, options })),
        ),
      ),
      Arr.getSomes,
      (rules) => Arr.sort(rules, byId),
    );
