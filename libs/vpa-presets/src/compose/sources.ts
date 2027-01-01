import {
  Array as Arr,
  Effect,
  Formatter,
  Predicate,
  Record as Rec,
  Result,
  String as Str,
  pipe,
} from "effect";
import type { UserConfig } from "vite-plus";

import { isPreset } from "#/define-preset.ts";
import type { Preset, PresetBody } from "#/define-preset.ts";
import { ANYTHING, inDirectory, isGlob } from "#/overlapping-globs/index.ts";

import { disagreedAmong } from "./disagreed.ts";
import type { Choice } from "./disagreed.ts";
import { REASON_BLANK, listed, misfit, problem, voiceText } from "./problem.ts";
import type { Problem } from "./problem.ts";
import { isNothing, isRecord, recordOf, wholeOf } from "./section.ts";
import type { Fields, Section } from "./section.ts";
import { isDirect, isHeardIn } from "./speaker.ts";
import type { Speaker } from "./speaker.ts";

/** @hime5 vpa-presets.compose.given */
export interface Given {
  readonly name: string;
  readonly directory?: string;
  readonly isDistributor?: boolean;
  readonly config: unknown;
}

/** @hime5 vpa-presets.compose.source */
export interface Source extends Given {
  readonly config: UserConfig;
}

/** @hime5 vpa-presets.compose.catalog */
export type Catalog = Readonly<Record<string, Preset>>;

const sectionBy = (by: Speaker, value: unknown): Section => ({ by, area: wholeOf(by), value });

const isBlank = (reason: string): boolean => Arr.contains(["", REASON_BLANK], Str.trim(reason));

const choicesIn = ({ config }: Given): Fields => recordOf(recordOf(config)["presets"]);

const complaintsAt = (place: string, value: unknown, isLine: boolean): readonly Problem[] => {
  if (!isRecord(value)) {
    const [written] = Str.split(Formatter.format(value), "\n");
    return [problem(`${place}は、ふつうのオブジェクトで書く`, `書いてあるのは ${written}`)];
  }
  return Arr.liftPredicate(() => isLine && isNothing(value))(
    problem(`${place}は空で、何も変えない`, "消す"),
  );
};

const misshapenIn = ({ name, config }: Given): readonly Problem[] => {
  const { presets = {} } = recordOf(config);
  const { except = {} } = recordOf(presets);
  return [
    ...complaintsAt(`${name} の設定`, config, false),
    ...complaintsAt(`${name} の presets `, presets, false),
    ...complaintsAt(`${name} の except `, except, false),
    ...pipe(
      Rec.toEntries(recordOf(except)),
      Arr.flatMap(([target, reasons]) =>
        complaintsAt(`${name} の except › ${target} `, reasons, true),
      ),
    ),
  ];
};

const misplacedIn = ({ name, directory = "" }: Given): readonly Problem[] =>
  Arr.liftPredicate(() => !isGlob(inDirectory(directory, ANYTHING)))(
    problem(
      `${name} のディレクトリー ${directory} は使えない`,
      "リポジトリのルートから libs/a の形で渡す。記号は使えない。ルートは空にする",
    ),
  );

const catalogChoicesIn =
  (catalog: Catalog) =>
  (source: Given): readonly Choice[] => {
    const { name: file, directory = "" } = source;
    return pipe(
      Rec.toEntries(choicesIn(source)),
      Arr.filter(([name]) => Rec.has(catalog, name)),
      Arr.map(([name, value]) => ({ file, directory, name, value })),
    );
  };

const bodyOf = (
  catalog: Catalog,
  head: string,
  [name, choice]: readonly [string, unknown],
): Result.Result<PresetBody, Problem> => {
  const preset = catalog[name] ?? choice;
  if (!isPreset(preset)) {
    const names = listed(Rec.keys(catalog));
    return Result.fail(problem(`${head} というプリセットは無い`, `あるのは ${names}`));
  }
  if (isBlank(preset.reason)) {
    return Result.fail(problem(`${head} に理由が無い`, "そう決めた理由を書く"));
  }
  return pipe(
    preset.bodyFor(preset === choice || choice),
    Result.mapError(misfit(`${head} の引数`)),
  );
};

const presetSections =
  (catalog: Catalog, { name: file, directory = "", isDistributor = false }: Given) =>
  ([name, choice]: readonly [string, unknown]): Result.Result<readonly Section[], Problem> => {
    const isRepository = !(isDistributor || Rec.has(catalog, name));
    return pipe(
      bodyOf(catalog, `${file} の presets › ${name}`, [name, choice]),
      Result.map(({ reason, parts = {}, except = {} }) => {
        const by = { isRepository, name, directory, target: "", reason };
        return [
          sectionBy(by, parts),
          ...pipe(
            Rec.toEntries(except),
            Arr.map(([target, value]) => sectionBy({ ...by, target }, value)),
          ),
        ];
      }),
    );
  };

const ownSections = (source: Given): readonly Section[] => {
  const { name, directory = "", config } = source;
  const by = { isRepository: true, name, directory, target: "", reason: "" };
  const { except } = choicesIn(source);
  const excepted = pipe(
    Rec.toEntries(recordOf(except)),
    Arr.flatMap(([target, reasons]) =>
      pipe(
        Rec.toEntries(recordOf(reasons)),
        Arr.map(([reason, value]) => sectionBy({ ...by, target, reason }, value)),
      ),
    ),
  );
  return [sectionBy(by, Rec.remove(recordOf(config), "presets")), ...excepted];
};

export const readSources = (
  catalog: Catalog,
  sources: readonly Given[],
): Result.Result<readonly Section[], readonly Problem[]> => {
  const [given, unread] = pipe(
    sources,
    Arr.flatMap((source) => {
      const chosen = Rec.remove(choicesIn(source), "except");
      return pipe(Rec.toEntries(chosen), Arr.map(presetSections(catalog, source)));
    }),
    Arr.separate,
  );
  const spoken = Arr.flatten(given);
  const own = pipe(sources, Arr.flatMap(ownSections));
  const unreasoned = pipe(
    own,
    Arr.filter(({ by }) => by.target !== "" && isBlank(by.reason)),
    Arr.map(({ by }) =>
      problem(`${voiceText({ ...by, reason: REASON_BLANK })}に理由が無い`, "そう決めた理由を書く"),
    ),
  );
  const misshapen = pipe(
    [...spoken, ...own],
    Arr.flatMap(({ by, value }) =>
      complaintsAt(voiceText(by), value, by.isRepository && by.target !== ""),
    ),
  );
  const problems = [
    ...pipe(sources, Arr.flatMap(misplacedIn)),
    ...pipe(sources, Arr.flatMap(misshapenIn)),
    ...pipe(sources, Arr.flatMap(catalogChoicesIn(catalog)), disagreedAmong),
    ...unread,
    ...unreasoned,
    ...misshapen,
  ];
  if (Arr.isReadonlyArrayNonEmpty(problems)) {
    return Result.fail(problems);
  }
  const heard = pipe(
    spoken,
    Arr.filter((section) => section.by.isRepository || isHeardIn(spoken)(section)),
  );
  return Result.succeed(
    pipe(
      [...heard, ...own],
      Arr.sortWith(({ by }) => Formatter.format(by), Str.Order),
      Arr.dedupe,
    ),
  );
};

const isLate = (part: unknown): part is () => unknown => Predicate.isFunction(part);

const builtPart =
  (by: Speaker) =>
  (part: unknown): Effect.Effect<unknown> => {
    if (isDirect(by) || !isLate(part)) {
      return Effect.succeed(part);
    }
    return Effect.promise(() => Promise.resolve(part()));
  };

export const builtSections = (
  sections: readonly Section[],
  isWanted: (key: string) => boolean,
): Effect.Effect<readonly Section[]> =>
  Effect.forEach(
    sections,
    ({ by, value }) =>
      pipe(
        recordOf(value),
        Rec.filter((_part, key) => isWanted(key)),
        Rec.map(builtPart(by)),
        (wanted) => Effect.all(wanted, { concurrency: "unbounded" }),
        Effect.map((built) => sectionBy(by, built)),
      ),
    { concurrency: "unbounded" },
  );
