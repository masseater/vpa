import { Array as Arr, Equal, Option, Record as Rec, Struct, pipe } from "effect";

import { ANYTHING } from "#/overlapping-globs/index.ts";

import { CONFIG_FILE, listed, voiceText } from "./problem.ts";
import { areaIn, nested, textsIn, wholeOf } from "./section.ts";
import type { Section } from "./section.ts";
import { isPart, names } from "./speaker.ts";
import type { Speaker } from "./speaker.ts";
import { itemTopics, lineOf, topicOf } from "./topic.ts";
import type { Line, Topic } from "./topic.ts";

/** @hime5 vpa-presets.compose.banned-dependencies */
const BANNED_DEPENDENCIES = ["fallow", "bannedDependencies"];

/** @hime5 vpa-presets.compose.banned-files */
export const BANNED_FILES = "bannedFiles";

export const isDependencyBan = (place: readonly string[]): boolean =>
  Equal.equals(place, BANNED_DEPENDENCIES);

const banFrom = (lines: readonly Line[], written: readonly Line[]): Option.Option<object> => {
  const banning = pipe(lines, Arr.map(Struct.get("by")), Arr.filter(isPart));
  const askers = pipe(banning, Arr.map(Struct.get("name")), listed);
  const voices = pipe(banning, Arr.map(voiceText), listed);
  const reason = `${voices}。残すなら、${CONFIG_FILE} の presets › except › ${askers} に理由を付けて書く`;
  const exclude = pipe(
    written,
    Arr.filter(({ value }) => value === false),
    Arr.flatMap(({ area }) => area.files),
  );
  const isLifted = Arr.isReadonlyArrayEmpty(banning) || Arr.contains(exclude, ANYTHING);
  return Option.liftPredicate({ reason, exclude }, () => !isLifted);
};

const bannedBy = ({ by }: Section): Line => {
  if (by.target === "") {
    return lineOf(by, true);
  }
  return lineOf(by, false, wholeOf(by));
};

export const dependencyTopics = (sections: readonly Section[]): readonly Topic[] =>
  itemTopics({
    place: BANNED_DEPENDENCIES,
    isRuled: true,
    names: pipe(
      sections,
      Arr.flatMap(({ value }) => textsIn(value)),
    ),
    linesFor: (name) =>
      pipe(
        sections,
        Arr.filter(({ value }) => Arr.contains(textsIn(value), name)),
        Arr.map(bannedBy),
      ),
    partsFor: ({ names: banned, lines }, written) => {
      const ban = banFrom(lines, written);
      const bans = Rec.fromIterableWith(banned, (name) => [name, ban]);
      return [nested(BANNED_DEPENDENCIES, Rec.getSomes(bans))];
    },
  });

const subjectOf = ({ name, target }: Speaker): string => {
  if (target === "") {
    return name;
  }
  return target;
};

const entryFor =
  (sections: readonly Section[]) =>
  ({ by, value }: Section): object => {
    const { files, excludeFiles } = areaIn(by, value);
    const lifted = pipe(
      sections,
      Arr.filter((other) => names(other.by, by)),
      Arr.flatMap((other) => areaIn(other.by, other.value).files),
    );
    return {
      preset: by.name,
      reason: by.reason,
      files,
      excludeFiles: [...excludeFiles, ...lifted],
    };
  };

const fileTopicIn =
  (sections: readonly Section[]) =>
  (same: readonly Section[]): Topic => {
    const lines = pipe(
      same,
      Arr.filter(({ by }) => by.isRepository || isPart(by)),
      Arr.map(({ by, area, value }) => lineOf(by, value, area)),
    );
    const entries = pipe(
      same,
      Arr.filter(({ by }) => isPart(by)),
      Arr.map(entryFor(sections)),
    );
    return {
      ...topicOf({ place: [], isRuled: true }, { names: [BANNED_FILES], lines }),
      partsFrom: () => [{ [BANNED_FILES]: entries }],
    };
  };

export const fileTopics = (sections: readonly Section[]): readonly Topic[] =>
  pipe(
    sections,
    Arr.groupBy(({ by }) => subjectOf(by)),
    Rec.values,
    Arr.map(fileTopicIn(sections)),
  );
