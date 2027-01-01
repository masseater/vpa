import type { fallow } from "@r_masseater/vpa-fallow";
import type { gitHooks } from "@r_masseater/vpa-git-hooks";
import { Option, Predicate, Result, Schema, pipe } from "effect";
import type { UserConfig } from "vite-plus";

/** @hime5 vpa-presets.define-preset.tool-values */
interface ToolValues {
  readonly bannedFiles?: {
    readonly files: readonly string[];
    readonly excludeFiles?: readonly string[];
  };
  readonly fallow?: ReturnType<typeof fallow>["settings"]["Encoded"] & {
    readonly bannedDependencies?: readonly string[];
  };
  readonly gitHooks?: ReturnType<typeof gitHooks>["settings"]["Encoded"];
}

/** @hime5 vpa-presets.define-preset.values */
type Values = Omit<UserConfig, keyof ToolValues | "presets"> & ToolValues;

/** @hime5 vpa-presets.define-preset.parts */
export type Parts = {
  readonly [Key in keyof Values]: Values[Key] | (() => Promise<Values[Key]> | Values[Key]);
};

/** @hime5 vpa-presets.define-preset.exceptions */
export type Exceptions = Readonly<
  Record<string, Parts & { readonly bannedFiles?: { readonly excludeFiles?: never } }>
>;

/** @hime5 vpa-presets.define-preset.body */
export interface PresetBody {
  readonly reason: string;
  readonly parameters?: never;
  readonly parts?: Parts;
  readonly except?: Exceptions;
}

export interface ParameterizedPreset<Decoded, Encoded> {
  readonly reason: string;
  readonly parameters: Schema.Codec<Decoded, Encoded>;
  readonly parts: (parameters: Decoded) => Parts;
  readonly except?: Exceptions;
}

/** @hime5 vpa-presets.define-preset.body-for */
type BodyFor = (choice: unknown) => Result.Result<PresetBody, { readonly message: string }>;

export interface Preset<Parameters = unknown> {
  readonly reason: string;
  readonly bodyFor: BodyFor;
  readonly parameters?: Parameters;
}

const isPlain = <Decoded, Encoded>(
  definition: ParameterizedPreset<Decoded, Encoded> | PresetBody,
): definition is PresetBody => Predicate.isUndefined(definition.parameters);

/** @hime5 vpa-presets.define-preset.without-parameters */
const withoutParameters = Schema.decodeUnknownResult(Schema.Literal(true), { reportInput: true });

export const definePreset = <Decoded, Encoded = true>(
  definition: ParameterizedPreset<Decoded, Encoded> | PresetBody,
): Preset<Encoded> => ({
  reason: definition.reason,
  bodyFor: (choice): ReturnType<BodyFor> => {
    if (isPlain(definition)) {
      return pipe(
        withoutParameters(choice),
        Result.map(() => definition),
      );
    }
    const { reason, parameters, parts, except = {} } = definition;
    return pipe(
      Option.liftPredicate(choice, (given) => given !== true),
      Option.getOrElse(() => ({})),
      Schema.decodeUnknownResult(parameters, { onExcessProperty: "error", reportInput: true }),
      Result.map((given) => ({ reason, parts: parts(given), except })),
    );
  },
});

export const isPreset = (value: unknown): value is Preset =>
  Predicate.hasProperty(value, "bodyFor");

type Choice<Parameters> = Partial<Parameters> extends Parameters ? Parameters | true : Parameters;

type ParametersOf<Given> = Given extends Preset<infer Parameters> ? Parameters : never;

/** @hime5 vpa-presets.define-preset.local-name */
type LocalName = `local/${string}`;

export type SelectionOf<Presets> = Readonly<Record<LocalName, Preset<true>>> & {
  readonly [Name in keyof Presets]?: Choice<ParametersOf<Presets[Name]>>;
} & {
  readonly except?: Readonly<Record<LocalName, Exceptions>> & {
    readonly [Name in keyof Presets]?: Exceptions;
  };
};
