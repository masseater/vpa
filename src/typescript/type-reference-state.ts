import { Option, Function as Fn } from "effect";

import type {
  Features,
  ResolutionMode,
  ResolutionState,
  ResolverHost,
  ResolverOptions,
} from "./resolution-types.ts";
import { ALL_FEATURES, NO_FEATURES, createOutcome, getConditions } from "./resolver-state.ts";
import { resolveNestedModule } from "./resolver.ts";

/**
 * Argument count at which the dual state builder is called with the request first rather than
 * curried by host.
 * @hime5 vite-plus-adopt.type-reference-state.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * A triple-slash types reference to resolve: the referenced name, the file that holds it, the
 * compiler options and the import mode if one applies.
 */
export interface TypeReferenceRequest {
  readonly name: string;
  readonly containingFile: string;
  readonly options: ResolverOptions;
  readonly mode: Option.Option<ResolutionMode>;
}

/** Export conditions to match in package.json, empty when the exports field is not consulted. */
const conditionsFor = (
  request: TypeReferenceRequest,
  exportsEnabled: boolean,
): readonly string[] => {
  if (!exportsEnabled) {
    return [];
  }
  return getConditions(request.options, request.mode);
};

/**
 * Picks the resolver features a types reference may use, turning them all off for plain Node10
 * resolution without a mode.
 */
const featuresFor = (request: TypeReferenceRequest): Features => {
  if (request.options.moduleResolution !== "Node10" || Option.isSome(request.mode)) {
    return ALL_FEATURES;
  }
  return NO_FEATURES;
};

/**
 * Builds the initial resolver state for resolving a types reference against a host, mirroring how
 * TypeScript sets it up.
 */
export const stateFor: {
  (host: ResolverHost): (request: TypeReferenceRequest) => ResolutionState;
  (request: TypeReferenceRequest, host: ResolverHost): ResolutionState;
} = Fn.dual(
  DATA_FIRST_ARITY,
  (request: TypeReferenceRequest, host: ResolverHost): ResolutionState => {
    const kind = request.options.moduleResolution;
    const features = {
      ...featuresFor(request),
      esmMode: kind === "Node16" && Option.contains(request.mode, "ESNext"),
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
