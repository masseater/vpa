import { Option, Function as Fn } from "effect";

import type {
  Features,
  ResolutionMode,
  ResolutionState,
  ResolverHost,
  ResolverOptions,
} from "#/typescript/resolution/index.ts";
import { EMIT_MODULE_KIND } from "#/typescript/resolution/index.ts";

import { ALL_FEATURES, NO_FEATURES, createOutcome, getConditions } from "./resolver-state.ts";
import { resolveNestedModule } from "./resolver.ts";

/** @hime5 vpa-attw.type-reference-state.data-first-arity */
const DATA_FIRST_ARITY = 2;

/** @hime5 vpa-attw.type-reference-state.type-reference-request */
export interface TypeReferenceRequest {
  readonly name: string;
  readonly containingFile: string;
  readonly options: ResolverOptions;
  readonly mode: Option.Option<ResolutionMode>;
}

const conditionsFor = (
  request: TypeReferenceRequest,
  exportsEnabled: boolean,
): readonly string[] => {
  if (!exportsEnabled) {
    return [];
  }
  return getConditions(request.options, request.mode);
};

const featuresFor = (request: TypeReferenceRequest): Features => {
  if (request.options.moduleResolution !== "Node10" || Option.isSome(request.mode)) {
    return ALL_FEATURES;
  }
  return NO_FEATURES;
};

export const stateFor: {
  (host: ResolverHost): (request: TypeReferenceRequest) => ResolutionState;
  (request: TypeReferenceRequest, host: ResolverHost): ResolutionState;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (request: TypeReferenceRequest, host: ResolverHost): ResolutionState => {
    const kind = request.options.moduleResolution;
    const features = {
      ...featuresFor(request),
      esmMode: kind === "Node16" && Option.contains(request.mode, EMIT_MODULE_KIND.ESNext),
    };
    return {
      host,
      trace: Option.none(),
      options: request.options,
      cache: Option.none(),
      packageJsonCache: Option.none(),
      features,
      conditions: conditionsFor(request, features.exports),
      candidateIsFromPackageJsonField: false,
      outcome: createOutcome(),
      resolveNested: resolveNestedModule,
    };
  },
);
