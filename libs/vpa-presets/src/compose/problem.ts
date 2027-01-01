import {
  Array as Arr,
  Formatter,
  Number as Num,
  Record as Rec,
  Schema,
  String as Str,
  identity,
  pipe,
} from "effect";

import { inDirectory, isEverywhere, isGlob } from "#/overlapping-globs/index.ts";
import type { Area } from "#/overlapping-globs/index.ts";

import type { Kind, Verdict } from "./decide.ts";
import { isDirect, isPart } from "./speaker.ts";
import type { Speaker } from "./speaker.ts";
import type { Line, Topic } from "./topic.ts";

/** @hime5 vpa-presets.compose.problem */
export interface Problem {
  readonly head: string;
  readonly lines: readonly string[];
}

/** @hime5 vpa-presets.compose.reason-blank */
export const REASON_BLANK = "<理由>";

/** @hime5 vpa-presets.compose.config-file */
export const CONFIG_FILE = "vite.config.ts";

const taggedError = Schema.TaggedError;

export class PresetError extends taggedError<PresetError, { readonly brand: unique symbol }>()(
  "PresetError",
  { message: Schema.String },
) {}

export const problem = (head: string, ...lines: readonly string[]): Problem => ({ head, lines });

export const misfit =
  (subject: string) =>
  ({ message }: { readonly message: string }): Problem =>
    problem(`${subject}が合わない`, ...Str.split(message, "\n"));

export const listed = (names: readonly string[]): string =>
  pipe(Arr.dedupe(names), Arr.sortWith(identity, Str.Order), Arr.join("、"));

export const strayGlobs = (place: string, { files, excludeFiles }: Area): readonly Problem[] =>
  pipe(
    [...files, ...excludeFiles],
    Arr.filter((glob) => !isGlob(glob)),
    Arr.map((glob) =>
      problem(`${place} の ${glob} は使えない`, "`/` を入れ、記号は `*`、`**`、`{a,b}` だけで書く"),
    ),
  );

const areaText = ({ area }: Line): string => {
  if (isEverywhere(area)) {
    return "";
  }
  const [first = "[]", ...others] = area.files;
  const covered = Arr.join([first, ...others], "、");
  if (Arr.isReadonlyArrayEmpty(area.excludeFiles)) {
    return ` ${covered} に`;
  }
  return ` ${covered}（${Arr.join(area.excludeFiles, "、")} を除く）に`;
};

export const voiceText = (by: Speaker): string => {
  const { name, target, reason } = by;
  if (isDirect(by)) {
    return `${name} `;
  }
  if (isPart(by)) {
    return `${name}「${reason}」`;
  }
  return `${name} の except › ${target}「${reason}」`;
};

const about =
  (topic: Topic, sides: readonly Line[]) =>
  (what: string, ...advice: readonly string[]): Problem => {
    const texts = pipe(
      sides,
      Arr.map((line) => {
        const value = Formatter.format(topic.shownFor(line));
        return `${value} … ${voiceText(line.by)}が${areaText(line)}求める`;
      }),
      Arr.dedupe,
    );
    return problem(`${Arr.join(topic.path, " › ")} ${what}`, ...texts, ...advice);
  };

const configFor = ({ directory }: Speaker): string => inDirectory(directory, CONFIG_FILE);

const removal = (by: Speaker): string => `${voiceText(by)}の行を消`;

const rewriting = (by: Speaker, presets: string): readonly string[] => [
  `${removal(by)}し、${configFor(by)} に次を書く`,
  `  presets: { ${presets} }`,
];

/** @hime5 vpa-presets.compose.told */
const TOLD: Readonly<Record<Kind, (topic: Topic, verdict: Verdict) => Problem>> = {
  refused: (topic, { by, lines, against }) =>
    about(topic, [...lines, ...against])(
      "は、リポジトリからは緩められない",
      ...Arr.liftPredicate(() => Arr.isReadonlyArrayEmpty(against))(
        "求めるプリセットは無いので、道具の既定を切るか、何も変えないかになる",
      ),
      `${removal(by)}す。変えるなら、プリセットを直す`,
    ),
  except: (topic, { by, lines, against, exceptions }) => {
    const written = pipe(
      exceptions,
      Rec.map((moved) => ({ [REASON_BLANK]: topic.adviceFor(moved) })),
    );
    const presets = `except: ${Formatter.format(written)}`;
    return about(topic, [...lines, ...against])(
      "は、理由を付けて except に書く",
      ...rewriting(by, presets),
    );
  },
  local: (topic, { by, lines }) => {
    const definition = Formatter.format({ reason: REASON_BLANK, parts: topic.adviceFor(lines) });
    const presets = `"local/<名前>": definePreset(${definition})`;
    return about(topic, lines)("は、理由を付けて presets に書く", ...rewriting(by, presets));
  },
  idle: (topic, { by, lines }) =>
    about(topic, lines)(
      "に、何も変えない行がある",
      `空か、もう同じ値に決まっているか、相手が求めていない。${removal(by)}す`,
    ),
};

export const problemOf =
  (topic: Topic) =>
  (verdict: Verdict): Problem =>
    TOLD[verdict.kind](topic, verdict);

export const leaking = (topic: Topic, line: Line): Problem =>
  about(topic, [line])(
    "は、リポジトリ全体に効く",
    `${configFor(line.by)} から消し、ルートの ${CONFIG_FILE} に書く`,
  );

export const clash = (
  topic: Topic,
  sides: readonly Line[],
  examples: readonly string[],
): Problem => {
  const shown = pipe(
    examples,
    Arr.map((path) => `。例: ${path}`),
  );
  return about(topic, sides)(
    `が食い違う${Arr.join(shown, "")}`,
    "1 つに揃える。プリセット同士なら、勝たせる側の except に相手を書く",
  );
};

export const unwritable = (topic: Topic, what: string, advice: string): Problem =>
  about(topic, topic.lines)(what, advice);

const textOf = ({ head, lines }: Problem, index: number): string => {
  const mark = `${Num.increment(index)}. `;
  const indented = pipe(
    lines,
    Arr.map((line) => `${Str.repeat(mark.length)(" ")}${line}`),
  );
  return Arr.join([`${mark}${head}`, ...indented], "\n");
};

export const presetError = (problems: readonly Problem[]): PresetError => {
  const texts = pipe(
    problems,
    Arr.sortWith(({ head, lines }) => Arr.join([head, ...lines], "\n"), Str.Order),
    Arr.dedupe,
    Arr.map(textOf),
  );
  return PresetError.make({
    message: `プリセットから設定を組み立てられない（${texts.length} 件）\n\n${Arr.join(texts, "\n\n")}\n`,
  });
};
