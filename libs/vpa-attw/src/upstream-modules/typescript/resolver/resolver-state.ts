import { MutableRef, Option, Array as Arr, pipe } from "effect";

import { dual2, dual3 } from "#/upstream-modules/typescript/dual.ts";
import type {
  Features,
  NestedResolution,
  Outcome,
  ResolutionMode,
  ResolutionResult,
  ResolutionState,
  ResolverOptions,
} from "#/upstream-modules/typescript/resolution/index.ts";
import { EMIT_MODULE_KIND } from "#/upstream-modules/typescript/resolution/index.ts";

/** @hime5 vpa-attw.resolver-state.worker-request */
export interface WorkerRequest extends NestedResolution {
  readonly features: Features;
  readonly options: ResolverOptions;
  readonly conditions: Option.Option<readonly string[]>;
}

export type WorkerContext = Pick<ResolutionState, "cache" | "host" | "trace">;

/** @hime5 vpa-attw.resolver-state.optional-condition */
type OptionalCondition = readonly [string, (options: ResolverOptions) => boolean];

/** @hime5 vpa-attw.resolver-state.no-features */
export const NO_FEATURES: Features = {
  imports: false,
  selfName: false,
  exports: false,
  patternTrailers: false,
  esmMode: false,
};

/** @hime5 vpa-attw.resolver-state.all-features */
export const ALL_FEATURES: Features = {
  imports: true,
  selfName: true,
  exports: true,
  patternTrailers: true,
  esmMode: false,
};

/** @hime5 vpa-attw.resolver-state.optional-conditions */
const OPTIONAL_CONDITIONS: readonly OptionalCondition[] = [
  ["types", (options): boolean => !options.noDtsResolution],
  ["node", (options): boolean => options.moduleResolution !== "Bundler"],
];

export const createOutcome = (): Outcome => {
  const packageDirectory = MutableRef.make(false);
  const cached = MutableRef.make(Option.none<ResolutionResult>());
  return {
    markResolvedPackageDirectory: (): void => {
      MutableRef.set(packageDirectory, true);
    },
    resolvedPackageDirectory: () => MutableRef.get(packageDirectory),
    rememberResultFromCache: (result): void => {
      MutableRef.set(cached, Option.some(result));
    },
    resultFromCache: () => MutableRef.get(cached),
  };
};

const moduleCondition = (esm: boolean): string => {
  if (esm) {
    return "import";
  }
  return "require";
};

const isUnconditional = (options: ResolverOptions, mode: Option.Option<ResolutionMode>): boolean =>
  Option.isNone(mode) && options.moduleResolution === "Node10";

const usesImportCondition = (
  options: ResolverOptions,
  mode: Option.Option<ResolutionMode>,
): boolean =>
  mode.pipe(
    Option.map((kind) => kind === EMIT_MODULE_KIND.ESNext),
    Option.getOrElse(() => options.moduleResolution === "Bundler"),
  );

export const getConditions = dual2(
  (options: ResolverOptions, mode: Option.Option<ResolutionMode>): readonly string[] => {
    if (isUnconditional(options, mode)) {
      return [];
    }
    const optional = pipe(
      OPTIONAL_CONDITIONS,
      Arr.filter(([, applies]) => applies(options)),
      Arr.map(([name]) => name),
    );
    return [moduleCondition(usesImportCondition(options, mode)), ...optional];
  },
);

export const workerMode = (request: WorkerRequest): Option.Option<ResolutionMode> => {
  if (request.options.moduleResolution !== "Node16") {
    return Option.none();
  }
  if (request.features.esmMode) {
    return Option.some(EMIT_MODULE_KIND.ESNext);
  }
  return Option.some(EMIT_MODULE_KIND.CommonJS);
};

export const nestedRequest = dual2(
  (state: ResolutionState, nested: NestedResolution): WorkerRequest => ({
    features: state.features,
    moduleName: nested.moduleName,
    containingDirectory: nested.containingDirectory,
    options: state.options,
    extensions: nested.extensions,
    conditions: Option.some(state.conditions),
  }),
);

export const nestedContext = (state: ResolutionState): WorkerContext => ({
  host: state.host,
  trace: state.trace,
  cache: state.cache,
});

export const createState = dual3(
  (
    request: WorkerRequest,
    context: WorkerContext,
    conditions: readonly string[],
  ): Omit<ResolutionState, "resolveNested"> => ({
    host: context.host,
    trace: context.trace,
    options: request.options,
    cache: context.cache,
    packageJsonCache: context.cache.pipe(Option.map((cache) => cache.packageJson)),
    features: request.features,
    conditions,
    candidateIsFromPackageJsonField: false,
    outcome: createOutcome(),
  }),
);
