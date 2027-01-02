import { Array as Arr, Option, String as Str, pipe } from "effect";

/** @hime5 vpa-presets.overlapping-globs.area */
export interface Area {
  readonly files: readonly string[];
  readonly excludeFiles: readonly string[];
}

/** @hime5 vpa-presets.overlapping-globs.anything */
export const ANYTHING = "**";

/** @hime5 vpa-presets.overlapping-globs.everywhere */
export const EVERYWHERE: Area = { files: [ANYTHING], excludeFiles: [] };

/** @hime5 vpa-presets.overlapping-globs.separator */
export const SEPARATOR = "/";

/** @hime5 vpa-presets.overlapping-globs.no-names */
export const NO_NAMES = ["", ".", ".."];

/** @hime5 vpa-presets.overlapping-globs.refused-marks */
const REFUSED_MARKS = ["!", "?", "[", "(", "{", "}", "\\"];

export const patternsOf = (glob: string): readonly string[] => {
  const open = Option.getOrElse(Str.lastIndexOf("{")(glob), () => glob.length);
  const [listed, ...below] = pipe(glob, Str.slice(open + "{".length), Str.split("}"));
  if (Arr.isReadonlyArrayEmpty(below) || !Str.includes(",")(listed)) {
    return [glob];
  }
  const before = Str.takeLeft(open)(glob);
  return pipe(
    Str.split(listed, ","),
    Arr.flatMap((choice) => patternsOf(`${before}${choice}${Arr.join(below, "}")}`)),
  );
};

const isSegment = (segment: string): boolean =>
  segment === ANYTHING || !(Arr.contains(NO_NAMES, segment) || Str.includes(ANYTHING)(segment));

const isPattern = (pattern: string): boolean =>
  pattern === ANYTHING ||
  (Str.includes(SEPARATOR)(pattern) &&
    pipe(Str.split(pattern, SEPARATOR), Arr.every(isSegment)) &&
    !pipe(
      REFUSED_MARKS,
      Arr.some((mark) => Str.includes(mark)(pattern)),
    ));

export const isGlob = (glob: string): boolean => pipe(patternsOf(glob), Arr.every(isPattern));

export const inDirectory = (directory: string, glob: string): string => {
  if (directory === "") {
    return glob;
  }
  return `${directory}${SEPARATOR}${glob}`;
};

export const belowDirectory = (directory: string): ((glob: string) => string) =>
  Str.slice(inDirectory(directory, "").length);

export const isEverywhere = ({ files, excludeFiles }: Area): boolean =>
  Arr.contains(files, ANYTHING) && Arr.isReadonlyArrayEmpty(excludeFiles);
