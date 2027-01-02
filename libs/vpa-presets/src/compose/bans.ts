import { Array as Arr, Equal, Option, Record as Rec, Struct, pipe } from "effect";

import { ANYTHING } from "#/compose/overlapping-globs/index.ts";

import { listed, voiceText } from "./problem.ts";
import { nested, textsIn, wholeOf } from "./section.ts";
import type { Section } from "./section.ts";
import { isPart } from "./speaker.ts";
import { itemTopics, lineOf } from "./topic.ts";
import type { Line, Topic } from "./topic.ts";

/** @hime5 vpa-presets.compose.banned-dependencies */
const BANNED_DEPENDENCIES = ["fallow", "bannedDependencies"];

export const isDependencyBan = (place: readonly string[]): boolean =>
  Equal.equals(place, BANNED_DEPENDENCIES);

/** @hime5 vpa-presets.compose.ban */
interface Ban {
  readonly reason: string;
  readonly exclude: readonly string[];
}

const banFrom = (lines: readonly Line[], written: readonly Line[]): Option.Option<Ban> => {
  const banning = pipe(lines, Arr.map(Struct.get("by")), Arr.filter(isPart));
  const voices = pipe(banning, Arr.map(voiceText), listed);
  const reason = `${voices}。使うなら、プリセットを直す`;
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
