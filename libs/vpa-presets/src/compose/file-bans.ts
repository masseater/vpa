import { Array as Arr, Record as Rec, pipe } from "effect";

import { areaIn } from "./section.ts";
import type { Section } from "./section.ts";
import { isPart, names } from "./speaker.ts";
import type { Speaker } from "./speaker.ts";
import { lineOf, topicOf } from "./topic.ts";
import type { Topic } from "./topic.ts";

/** @hime5 vpa-presets.compose.banned-files */
export const BANNED_FILES = "bannedFiles";

const subjectOf = ({ name, target }: Speaker): string => {
  if (target === "") {
    return name;
  }
  return target;
};

/** @hime5 vpa-presets.compose.banned-files-entry */
interface BannedFilesEntry {
  readonly preset: string;
  readonly reason: string;
  readonly files: readonly string[];
  readonly excludeFiles: readonly string[];
}

const entryFor =
  (sections: readonly Section[]) =>
  ({ by, value }: Section): BannedFilesEntry => {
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
