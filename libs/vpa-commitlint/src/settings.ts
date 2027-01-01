import type { UserConfig as CommitlintConfig } from "@commitlint/types";
import { Array as Arr, Predicate, Record as Rec, Schema, Struct, pipe } from "effect";

/** @hime5 vpa-commitlint.settings.known-key */
type KnownKey = keyof {
  [Key in keyof CommitlintConfig as string extends Key ? never : Key]: Key;
};

/** @hime5 vpa-commitlint.settings.known-keys */
const KNOWN_KEYS: Readonly<Record<Exclude<KnownKey, "ignores">, true>> = {
  defaultIgnores: true,
  extends: true,
  formatter: true,
  helpUrl: true,
  parserPreset: true,
  plugins: true,
  prompt: true,
  rules: true,
};

const unknownIn = (settings: Readonly<CommitlintConfig>): readonly Schema.FilterIssue[] =>
  pipe(
    Rec.keys(settings),
    Arr.difference<string>(Struct.keys(KNOWN_KEYS)),
    Arr.map((name) => ({ path: [name], issue: "Expected a key of commitlint other than ignores" })),
  );

/** @hime5 vpa-commitlint.settings.settings */
export const SettingsSchema = Schema.declare(
  (input: unknown): input is Readonly<CommitlintConfig> => Predicate.isObject(input),
  { expected: "a commitlint config object" },
).check(Schema.makeFilter(unknownIn));

export type Settings = typeof SettingsSchema.Type;
