import {
  Array as Arr,
  Option,
  Predicate,
  Record as Rec,
  Result,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { topicsAt } from "./fields.ts";
import { BANNED_FILES, fileTopics } from "./file-bans.ts";
import { misfit, problem, strayGlobs, voiceText } from "./problem.ts";
import type { Problem } from "./problem.ts";
import { areaIn, fieldsIn, isRecord, opened, overridesIn, recordOf, textsIn } from "./section.ts";
import type { Section } from "./section.ts";
import { isPart } from "./speaker.ts";
import { lineOf } from "./topic.ts";
import type { Line, Topic } from "./topic.ts";

/** @hime5 vpa-presets.compose.category-count */
const CATEGORY_COUNT = 7;

/** @hime5 vpa-presets.compose.text-list */
const TextList = Schema.Array(Schema.String);

/** @hime5 vpa-presets.compose.fields-shape */
const FieldsShape = Schema.declare(isRecord, { expected: "object" });

/** @hime5 vpa-presets.compose.area-shape */
const AREA_SHAPE = { files: TextList, excludeFiles: Schema.optionalKey(TextList) };

/** @hime5 vpa-presets.compose.ban-shape */
const BanShape = FieldsShape.pipe(Schema.decodeTo(Schema.Struct(AREA_SHAPE)));

/** @hime5 vpa-presets.compose.override-shape */
const OverrideShape = FieldsShape.pipe(
  Schema.decodeTo(Schema.Struct({ ...AREA_SHAPE, rules: FieldsShape })),
);

const layerShapeOver = (below: Schema.Codec<unknown>): Schema.Codec<unknown> => {
  const bases = Schema.Union([Schema.String, below]).pipe(Schema.Array);
  const read = Schema.Struct({
    extends: Schema.Union([Schema.String, bases]).pipe(Schema.optionalKey),
    rules: Schema.optionalKey(FieldsShape),
    overrides: OverrideShape.pipe(Schema.Array, Schema.optionalKey),
    bannedDependencies: Schema.optionalKey(TextList),
    ignoreDependencies: Schema.optionalKey(TextList),
  });
  const others = Schema.Record(Schema.String, Schema.Unknown);
  return FieldsShape.pipe(Schema.decodeTo(Schema.StructWithRest(read, [others])));
};

/** @hime5 vpa-presets.compose.layer-shape */
const LayerShape: Schema.Codec<unknown> = layerShapeOver(Schema.suspend(() => LayerShape));

const isStrictBase = ({ by, value }: Section): boolean => {
  const { categories } = recordOf(value);
  const levels = pipe(
    Rec.values(recordOf(categories)),
    Arr.filter((level) => level === "error"),
  );
  return levels.length === CATEGORY_COUNT && !by.isRepository;
};

const isRulingIn =
  (key: string) =>
  ({ by, value }: Section): boolean => {
    const fields = Rec.keys(recordOf(value));
    const isRuling = Arr.isArrayNonEmpty(Arr.intersection(fields, ["categories", "rules"]));
    return isPart(by) && !by.isRepository && (key === "fmt" || isRuling);
  };

const misfitsAt = (
  place: string,
  shape: Schema.Codec<unknown>,
): ((value: unknown) => readonly Problem[]) => {
  const read = Schema.decodeUnknownResult(shape, {
    errors: "all",
    onExcessProperty: "error",
    reportInput: true,
  });
  return (value) =>
    Result.match(read(value), {
      onFailure: (error) => [misfit(`${place} の形`)(error)],
      onSuccess: () => [],
    });
};

const strayIn =
  (key: string) =>
  (section: Section): readonly Problem[] => {
    const place = `${voiceText(section.by)}の ${key}`;
    const misfits = pipe(
      Arr.liftPredicate(Predicate.isObject)(section.value),
      Arr.flatMap(misfitsAt(place, LayerShape)),
    );
    const areas = pipe(
      overridesIn(section),
      Arr.map((override) => areaIn(section.by, override)),
    );
    const unread = pipe(
      areas,
      Arr.filter(({ excludeFiles }) => key !== "lint" && Arr.isReadonlyArrayNonEmpty(excludeFiles)),
      Arr.map(() =>
        problem(
          `${place} › overrides に excludeFiles は書けない`,
          "読むのは lint だけである。除くファイルの値は、後の行に書く",
        ),
      ),
    );
    const globs = pipe(
      areas,
      Arr.flatMap((area) => strayGlobs(`${place} › overrides`, area)),
    );
    return [...misfits, ...unread, ...globs];
  };

const pluginOf = (rule: string): string =>
  Option.match(Str.lastIndexOf("/")(rule), {
    onNone: () => "",
    onSome: (end) => Str.takeLeft(end)(rule),
  });

const pluginsIn = (sections: readonly Section[]): readonly string[] =>
  pipe(
    sections,
    Arr.flatMap(({ value }) => Arr.ensure(value)),
    Arr.flatMap((plugin) => textsIn(recordOf(plugin)["name"] ?? plugin)),
  );

const namingHint = (plugin: string): readonly string[] =>
  Arr.liftPredicate(() => Str.isNonEmpty(plugin))(
    `jsPlugins で読むなら、{ name: "${plugin}", specifier: "<読み込む場所>" } の形で名前を付ける`,
  );

const unloadedIn = (sections: readonly Section[]): readonly Problem[] => {
  const { plugins = [], jsPlugins = [], rules = [] } = fieldsIn(sections);
  const loaded = pluginsIn([...plugins, ...jsPlugins]);
  const isUnloaded = (rule: string): boolean => !Arr.contains(loaded, pluginOf(rule));
  return pipe(
    rules,
    Arr.flatMap(({ by, value }) =>
      pipe(
        Rec.keys(recordOf(value)),
        Arr.filter(isUnloaded),
        Arr.map((rule) =>
          problem(
            `lint › rules › ${rule} のプラグインを読み込んでいない`,
            `${voiceText(by)}が求める`,
            `「${pluginOf(rule)}」が plugins にも jsPlugins にも無い。ルールは「eslint/max-lines」の形で書く`,
            ...namingHint(pluginOf(rule)),
          ),
        ),
      ),
    ),
  );
};

const mistakesIn = (key: string, sections: readonly Section[]): readonly Problem[] => {
  if (key === BANNED_FILES) {
    return pipe(
      sections,
      Arr.flatMap(({ by, value }) => {
        const place = `${voiceText(by)}の ${key}`;
        return [...misfitsAt(place, BanShape)(value), ...strayGlobs(place, areaIn(by, value))];
      }),
    );
  }
  const stray = pipe(sections, Arr.flatMap(strayIn(key)));
  if (key === "lint") {
    const layers = pipe(sections, Arr.flatMap(opened));
    return [...stray, ...unloadedIn(layers)];
  }
  return stray;
};

const weakIn = (sections: readonly Section[]): ((rule: string) => readonly Line[]) => {
  const { jsPlugins = [] } = fieldsIn(sections);
  const foreign = pluginsIn(jsPlugins);
  const base = pipe(
    sections,
    Arr.filter(isStrictBase),
    Arr.map(({ by, area }) => ({ ...lineOf(by, "error", area), isWeak: true })),
  );
  return (rule) =>
    pipe(
      base,
      Arr.filter(() => !Arr.contains(foreign, pluginOf(rule))),
    );
};

export const topicsIn = (
  key: string,
  given: readonly Section[],
): Result.Result<readonly Topic[], readonly Problem[]> => {
  const mistakes = mistakesIn(key, given);
  if (Arr.isReadonlyArrayNonEmpty(mistakes)) {
    return Result.fail(mistakes);
  }
  if (key === BANNED_FILES) {
    return Result.succeed(fileTopics(given));
  }
  const sections = pipe(given, Arr.flatMap(opened));
  const keyed = pipe(
    sections,
    Arr.map(({ by, area, value }) => ({ by, area, value: { [key]: value } })),
  );
  const isRuled = pipe(sections, Arr.some(isRulingIn(key)));
  return Result.succeed(
    topicsAt({ place: [], isRuled, speaking: [], weakFor: weakIn(sections) }, keyed),
  );
};
