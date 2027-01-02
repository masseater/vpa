import {
  Array as Arr,
  Option,
  Predicate,
  Record as Rec,
  String as Str,
  Struct,
  pipe,
} from "effect";

import { isEverywhere } from "#/compose/overlapping-globs/index.ts";

import { dependencyTopics, isDependencyBan } from "./bans.ts";
import { fieldsIn, isNothing, isRecord } from "./section.ts";
import type { Section } from "./section.ts";
import { isDirect, isPart } from "./speaker.ts";
import type { Speaker } from "./speaker.ts";
import { UNLISTED, groupsOf, itemTopics, lineOf, partAt, topicOf } from "./topic.ts";
import type { Line, Spot, Topic } from "./topic.ts";

/** @hime5 vpa-presets.compose.known */
export interface Known extends Spot {
  readonly speaking: readonly Speaker[];
  readonly weakFor: (rule: string) => readonly Line[];
}

/** @hime5 vpa-presets.compose.shared-field */
export const SHARED_FIELD = "ignoreDependencies";

/** @hime5 vpa-presets.compose.file-hiding-fields */
const FILE_HIDING_FIELDS = ["ignore", "ignorePatterns", "ignores"];

const isEach = (sections: readonly Section[], isKind: (value: unknown) => boolean): boolean =>
  pipe(
    sections,
    Arr.every(({ value }) => isKind(value)),
  );

const isBranch = (sections: readonly Section[]): boolean =>
  isEach(sections, isRecord) && !Rec.isEmptyReadonlyRecord(fieldsIn(sections));

const isList = (sections: readonly Section[]): boolean =>
  isEach(sections, Arr.isArray) &&
  pipe(
    sections,
    Arr.some(({ value }) => Arr.isArrayNonEmpty(Arr.ensure(value))),
  );

const isUncontested = ([first, ...others]: readonly Section[]): boolean =>
  Predicate.isNotUndefined(first) &&
  isEverywhere(first.area) &&
  isDirect(first.by) &&
  Arr.isReadonlyArrayEmpty(others);

const presetsIn = (sections: readonly Section[], others: readonly Speaker[]): readonly Speaker[] =>
  pipe(
    sections,
    Arr.map(Struct.get("by")),
    Arr.filter((by) => isPart(by) && !by.isRepository),
    Arr.dedupe,
    Option.liftPredicate(Arr.isReadonlyArrayNonEmpty),
    Option.getOrElse(() => others),
  );

const claimantsOf = (
  field: string,
  sections: readonly Section[],
  speaking: readonly Speaker[],
): readonly Speaker[] => {
  if (!Str.startsWith("ignore")(field) || field === SHARED_FIELD) {
    return [];
  }
  if (Arr.contains(FILE_HIDING_FIELDS, field)) {
    return speaking;
  }
  return presetsIn(sections, speaking);
};

const listTopics = (
  { place, isRuled }: Spot,
  sections: readonly Section[],
  claimants: readonly Speaker[],
): readonly Topic[] =>
  itemTopics({
    place,
    isRuled,
    names: pipe(
      sections,
      Arr.flatMap(({ value }) => Arr.ensure(value)),
    ),
    linesFor: (item) => {
      const saying = pipe(
        sections,
        Arr.filter(({ value }) => Arr.contains(Arr.ensure(value), item)),
        Arr.map(Struct.get("by")),
      );
      const silent = Arr.difference(claimants, saying);
      return [
        ...pipe(
          silent,
          Arr.map((by) => lineOf(by, UNLISTED)),
        ),
        ...pipe(
          saying,
          Arr.map((by) => lineOf(by, true)),
        ),
      ];
    },
    partsFor: ({ names }, written) =>
      pipe(
        written,
        Arr.filter(({ value }) => value === true),
        Arr.map((line) => partAt(place, names, line)),
      ),
  });

const ruleTopics = (known: Known, sections: readonly Section[]): readonly Topic[] => {
  const fields = fieldsIn(sections);
  const linesFor = (rule: string): readonly Line[] => [
    ...known.weakFor(rule),
    ...pipe(
      fields[rule] ?? [],
      Arr.map(({ by, area, value }) => lineOf(by, value, area)),
    ),
  ];
  return pipe(
    groupsOf(Rec.keys(fields), linesFor),
    Arr.map((group) => topicOf(known, group)),
  );
};

const plainTopic = (known: Known, name: string, sections: readonly Section[]): Topic =>
  topicOf(known, {
    names: [name],
    lines: pipe(
      sections,
      Arr.map(({ by, value }) => lineOf(by, value)),
    ),
  });

const silentTopics = (
  known: Known,
  name: string,
  sections: readonly Section[],
): readonly Topic[] => {
  const presets = pipe(
    sections,
    Arr.filter(({ by }) => !by.isRepository),
  );
  return pipe(
    sections,
    Arr.filter(({ by, value }) => by.isRepository && isNothing(value)),
    Arr.map((silent) => {
      const same = pipe(presets, Arr.map(Struct.assign({ value: silent.value })));
      return plainTopic(known, name, [...same, silent]);
    }),
  );
};

export const topicsAt = (known: Known, sections: readonly Section[]): readonly Topic[] => {
  const within = Arr.last(known.place);
  if (Option.contains(within, "rules")) {
    return ruleTopics(known, sections);
  }
  return pipe(
    Rec.toEntries(fieldsIn(sections)),
    Arr.flatMap(([name, own]) => {
      const speaking = presetsIn(own, known.speaking);
      const deeper = { ...known, place: [...known.place, name], speaking };
      const isOpen = known.isRuled || Str.startsWith("ignore")(name) || !isUncontested(own);
      const ways: readonly (readonly [boolean, () => readonly Topic[]])[] = [
        [isDependencyBan(deeper.place), (): readonly Topic[] => dependencyTopics(own)],
        [
          isBranch(own) && !Option.contains(within, "plugins"),
          (): readonly Topic[] => topicsAt(deeper, own),
        ],
        [
          isList(own),
          (): readonly Topic[] => listTopics(deeper, own, claimantsOf(name, own, known.speaking)),
        ],
      ];
      return pipe(
        ways,
        Arr.findFirst(([isSo]) => isSo && isOpen),
        Option.match({
          onNone: () => [plainTopic(known, name, own)],
          onSome: ([, open]) => [...silentTopics(known, name, own), ...open()],
        }),
      );
    }),
  );
};
