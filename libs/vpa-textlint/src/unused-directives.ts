import type { mergeOutcomes } from "@r_masseater/vpa";
import type { TextlintMessage } from "@textlint/kernel";
import { normalizeTextlintFilterRuleKey } from "@textlint/utils";
import { Array as Arr, Match, Predicate, String as Str, pipe } from "effect";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

/** @hime5 vpa-textlint.unused-directives.unused-directive */
const UNUSED_DIRECTIVE = "unused-directive";

/** @hime5 vpa-textlint.unused-directives.directive-filter */
const DIRECTIVE_FILTER = "comments";

/** @hime5 vpa-textlint.unused-directives.every-rule */
const EVERY_RULE = "*";

/** @hime5 vpa-textlint.unused-directives.text-start */
const TEXT_START = 0;

/** @hime5 vpa-textlint.unused-directives.first-column */
const FIRST_COLUMN = 1;

/** @hime5 vpa-textlint.unused-directives.line-end */
const LINE_END = /\r\n|\r|\n/v;

type Message = Pick<TextlintMessage, "range" | "ruleId">;

/** @hime5 vpa-textlint.unused-directives.ignore */
interface Ignore extends Message {
  readonly ignoringRuleId: string;
}

/**
 * @hime5 vpa-textlint.unused-directives.raised
 * @internal
 */
export interface Raised {
  readonly file: string;
  readonly text: string;
  readonly messages: readonly Message[];
}

/** @hime5 vpa-textlint.unused-directives.directive */
interface Directive {
  readonly file: string;
  readonly line: number;
  readonly column: number;
  readonly ruleId: string;
}

/**
 * @hime5 vpa-textlint.unused-directives.directives
 * @internal
 */
export interface Directives {
  readonly given: readonly Directive[];
  readonly hiding: readonly Directive[];
}

const isIgnore = (message: Message): message is Ignore =>
  Predicate.hasProperty(message, "ignoringRuleId");

/** @internal */
export const readsDirectives = (ruleId: string): boolean =>
  normalizeTextlintFilterRuleKey(ruleId) === DIRECTIVE_FILTER;

const hides =
  ({ range: [start, end], ignoringRuleId }: Ignore) =>
  ({ range: [from, to], ruleId }: Message): boolean =>
    start <= from && to <= end && (ignoringRuleId === EVERY_RULE || ignoringRuleId === ruleId);

const directiveOf =
  ({ file, text }: Raised) =>
  ({ range: [start], ignoringRuleId: ruleId }: Ignore): Directive => {
    const lines = pipe(text, Str.slice(TEXT_START, start), Str.split(LINE_END));
    return {
      file,
      line: lines.length,
      column: Str.length(Arr.lastNonEmpty(lines)) + FIRST_COLUMN,
      ruleId,
    };
  };

/** @internal */
export const directivesIn = (raised: Raised): Directives => {
  const directives = pipe(
    raised.messages,
    Arr.filter(isIgnore),
    Arr.filter(({ ruleId }) => readsDirectives(ruleId)),
  );
  const found = pipe(
    raised.messages,
    Arr.filter((message) => !isIgnore(message)),
  );
  const isHiding = (directive: Ignore): boolean => pipe(found, Arr.some(hides(directive)));
  return {
    given: pipe(directives, Arr.map(directiveOf(raised))),
    hiding: pipe(directives, Arr.filter(isHiding), Arr.map(directiveOf(raised))),
  };
};

const messageOf = (ruleId: string): string =>
  Match.value(ruleId).pipe(
    Match.when(EVERY_RULE, () => "This textlint-disable comment hides no message."),
    Match.orElse((rule) => `This textlint-disable comment hides no message of ${rule}.`),
  );

/** @internal */
export const unusedIn = (passes: readonly Directives[]): readonly Finding[] => {
  const hiding = pipe(
    passes,
    Arr.flatMap((pass) => pass.hiding),
  );
  return pipe(
    passes,
    Arr.flatMap((pass) => pass.given),
    Arr.difference(hiding),
    Arr.dedupe,
    Arr.map(({ file, line, column, ruleId }) => ({
      rule: UNUSED_DIRECTIVE,
      file,
      line,
      column,
      message: messageOf(ruleId),
    })),
  );
};
