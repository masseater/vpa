import {
  Array as Arr,
  Boolean as Bool,
  Predicate,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";

/** @hime5 vpa-git-hooks.scripts.mark */
const MARK = "# Written by vpa install from the gitHooks key of vite.config.ts";

/** @hime5 vpa-git-hooks.scripts.lfs-attribute */
const LFS_ATTRIBUTE = "filter=lfs";

/** @hime5 vpa-git-hooks.scripts.attributes-comment */
const COMMENT = "#";

/** @hime5 vpa-git-hooks.scripts.hidden-files */
const HIDDEN_FILES = "/.*";

/** @hime5 vpa-git-hooks.scripts.no-lines */
const NO_LINES: Readonly<Record<string, readonly string[]>> = {};

/** @hime5 vpa-git-hooks.scripts.lfs-lines */
const LFS_LINES: Readonly<Record<string, readonly string[]>> = {
  "post-checkout": ['git lfs post-checkout "$@"'],
  "post-commit": ['git lfs post-commit "$@"'],
  "post-merge": ['git lfs post-merge "$@"'],
  "pre-push": [
    "refs=$(cat)",
    `printf '%s\\n' "$refs" | git lfs pre-push "$@"`,
    "exec <<EOF",
    "$refs",
    "EOF",
  ],
};

/** @hime5 vpa-git-hooks.scripts.commands */
export type Commands = Readonly<Record<string, readonly string[] | undefined>>;

/** @hime5 vpa-git-hooks.scripts.script */
export interface Script {
  readonly name: string;
  readonly text: string;
}

const textOf = (lines: readonly string[]): string =>
  pipe(lines, Arr.map(Str.concat("\n")), Arr.join(""));

const setsLfs = (line: string): boolean => {
  const [pattern, ...attributes] = Str.split(Str.trim(line), /\s+/u);
  return !Str.startsWith(COMMENT)(pattern) && Arr.contains(attributes, LFS_ATTRIBUTE);
};

/** @internal */
export const usesLfs = (attributes: string): boolean =>
  pipe(Str.split(attributes, "\n"), Arr.some(setsLfs));

/** @internal */
export const scriptsOf = (commands: Commands, withLfs: boolean): readonly Script[] => {
  const listed = pipe(commands, Rec.filter(Predicate.isNotUndefined));
  return pipe(
    Bool.match(withLfs, { onFalse: () => NO_LINES, onTrue: () => LFS_LINES }),
    Rec.union(listed, (first, second) => [...first, ...second]),
    Rec.toEntries,
    Arr.map(([name, lines]) => ({ name, text: textOf([MARK, ...lines]) })),
  );
};

/** @internal */
export const isWritten = (text: string): boolean => Str.startsWith(MARK)(text);

/** @internal */
export const ignoreTextOf = (names: readonly string[]): string =>
  textOf([
    HIDDEN_FILES,
    ...pipe(
      names,
      Arr.map((name) => `/${name}`),
    ),
  ]);
