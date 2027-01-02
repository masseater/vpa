import { checksFailed, toolFailed } from "@r_masseater/vpa";
import {
  Array as Arr,
  Effect,
  Formatter,
  Option,
  Record as Rec,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { addonFileFor, exposes, openAddon, refuseOtherLine } from "#/addon/index.ts";
import type { ToolError, ToolServices } from "#/tool-types.ts";

import type { TreeLanguage } from "./language.ts";
import { languagesOf } from "./language.ts";

/** @hime5 vpa-lintframe.languages.problem */
export interface Problem {
  readonly line: number;
  readonly column: number;
  readonly message: string;
}

/** @hime5 vpa-lintframe.languages.read-output */
export interface ReadOutput {
  readonly path: string;
  readonly text?: string;
  readonly tree?: Uint8Array;
  readonly problem?: Problem;
}

/** @hime5 vpa-lintframe.languages.text-file */
export interface TextFile {
  readonly path: string;
  readonly text: string;
}

/** @hime5 vpa-lintframe.languages.fix */
export interface Fix {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** @hime5 vpa-lintframe.languages.addon */
export interface LanguageAddon {
  readonly languages: () => string;
  readonly readTrees: (
    root: string,
    language: string,
    paths: readonly string[],
  ) => readonly ReadOutput[];
  readonly parseTrees: (language: string, files: readonly TextFile[]) => readonly ReadOutput[];
  readonly readTexts: (root: string, paths: readonly string[]) => readonly ReadOutput[];
  readonly findText: (root: string, path: string) => string | null;
  readonly placeFixes: (written: string, fixes: readonly Fix[]) => readonly Fix[];
}

/** @hime5 vpa-lintframe.languages.plain-type */
const PlainTypeSchema = Schema.Union([
  Schema.Literals(["number", "flag", "text", "node"]),
  Schema.Array(Schema.String),
]);

/** @hime5 vpa-lintframe.languages.type */
const TypeSchema = Schema.Union([PlainTypeSchema, Schema.Struct({ optional: PlainTypeSchema })]);

/** @hime5 vpa-lintframe.languages.shape */
const ShapeSchema = Schema.Tuple([
  Schema.String,
  Schema.Array(Schema.Tuple([Schema.String, TypeSchema])),
]);

/** @hime5 vpa-lintframe.languages.described */
const DescribedSchema = Schema.Struct({
  name: Schema.String,
  extensions: Schema.Array(Schema.String),
  kinds: Schema.Array(ShapeSchema),
});

/** @hime5 vpa-lintframe.languages.offered */
const OfferedSchema = Schema.fromJsonString(
  Schema.Struct({ version: Schema.String, languages: Schema.Array(DescribedSchema) }),
);

export type Shape = typeof ShapeSchema.Type;

/** @hime5 vpa-lintframe.languages.loaded */
export interface LoadedLanguage {
  readonly name: string;
  readonly file: string;
  readonly addon: LanguageAddon;
  readonly shapes: readonly Shape[];
}

/** @hime5 vpa-lintframe.languages.loaded-addon */
interface LoadedAddon {
  readonly file: string;
  readonly addon: LanguageAddon;
  readonly offered: readonly (typeof DescribedSchema.Type)[];
}

/** @hime5 vpa-lintframe.languages.loaded-addons */
const loaded = new Map<string, LoadedAddon>();

const openLanguages = openAddon({
  isAddon: exposes<LanguageAddon>([
    "languages",
    "readTrees",
    "parseTrees",
    "readTexts",
    "findText",
    "placeFixes",
  ]),
  madeBy: "languages!",
});

const loadAddon = Effect.fn(function* loadAddon(
  url: string,
): Effect.fn.Return<LoadedAddon, ToolError, ToolServices> {
  const file = yield* addonFileFor(url);
  const addon = yield* openLanguages(file);
  const { version, languages: offered } = yield* Effect.try({
    try: () => addon.languages(),
    catch: toolFailed(file),
  }).pipe(Effect.flatMap(Schema.decodeEffect(OfferedSchema)), Effect.mapError(toolFailed(file)));
  yield* refuseOtherLine(file, version);
  const found = { file, addon, offered };
  loaded.set(url, found);
  return found;
});

const addonOf = (url: string): Effect.Effect<LoadedAddon, ToolError, ToolServices> =>
  pipe(
    Option.fromUndefinedOr(loaded.get(url)),
    Option.match({ onNone: () => loadAddon(url), onSome: Effect.succeed }),
  );

const sortedWith =
  (separator: string) =>
  (words: readonly string[]): string =>
    pipe(words, Arr.sortWith(String, Str.Order), Arr.join(separator));

const sorted = sortedWith(" ");

const valuesText = (values: Readonly<Record<string, unknown>>): string =>
  pipe(
    Rec.toEntries(values),
    Arr.map(([name, type]) => `${name}: ${Formatter.formatJson(type)}`),
    sortedWith(", "),
  );

const kindLines = (
  kinds: Readonly<Record<string, Readonly<Record<string, unknown>>>>,
): readonly string[] =>
  pipe(
    Rec.toEntries(kinds),
    Arr.map(([name, values]) => `${name}: { ${valuesText(values)} }`),
  );

const shapeLines = (shapes: readonly Shape[]): readonly string[] =>
  kindLines(
    pipe(
      shapes,
      Arr.map(([name, values]) => [name, Rec.fromEntries(values)] as const),
      Rec.fromEntries,
    ),
  );

const misfitsIn = (
  { extensions, kinds }: TreeLanguage,
  described: typeof DescribedSchema.Type,
): readonly string[] => {
  const extensionMisfits = pipe(
    [`extensions: ${sorted(described.extensions)}`],
    Arr.filter((line) => line !== `extensions: ${sorted(extensions)}`),
  );
  const kindMisfits = pipe(
    Option.fromUndefinedOr(kinds),
    Option.match({
      onNone: () => [],
      onSome: (table) => {
        const written = kindLines(table);
        const offered = shapeLines(described.kinds);
        return [
          ...pipe(
            Arr.difference(offered, written),
            Arr.map((line) => `足すか直す: ${line}`),
          ),
          ...pipe(
            Arr.difference(written, offered),
            Arr.map((line) => `消すか直す: ${line}`),
          ),
        ];
      },
    }),
  );
  return [...extensionMisfits, ...kindMisfits];
};

/** @internal */
export const loadLanguage: (
  language: TreeLanguage,
) => Effect.Effect<LoadedLanguage, ToolError, ToolServices> = Effect.fn(function* loadLanguage(
  language: TreeLanguage,
): Effect.fn.Return<LoadedLanguage, ToolError, ToolServices> {
  const { file, addon, offered } = yield* addonOf(language.native);
  const described = yield* pipe(
    offered,
    Arr.findFirst(({ name }) => name === language.name),
    Effect.fromOption,
    Effect.mapError(() =>
      checksFailed(
        `${file} に言語 ${language.name} が無い`,
        pipe(
          offered,
          Arr.map(({ name }) => name),
        ),
      ),
    ),
  );
  const misfits = misfitsIn(language, described);
  if (Arr.isReadonlyArrayNonEmpty(misfits)) {
    return yield* checksFailed(
      `言語 ${language.name} の nativeLanguage が ${file} と合わない`,
      misfits,
    );
  }
  return { name: language.name, file, addon, shapes: described.kinds };
});

/** @internal */
export const loadLanguagesOf = (
  rules: readonly unknown[],
): Effect.Effect<void, ToolError, ToolServices> =>
  Effect.forEach(pipe(rules, Arr.flatMap(languagesOf), Arr.dedupe), loadLanguage, {
    concurrency: 1,
    discard: true,
  });

/** @internal */
export const languageFilesOf = (rules: readonly unknown[]): readonly string[] =>
  pipe(
    rules,
    Arr.flatMap(languagesOf),
    Arr.map(({ native }) => Option.fromUndefinedOr(loaded.get(native))),
    Arr.getSomes,
    Arr.map(({ file }) => file),
    Arr.dedupe,
  );
