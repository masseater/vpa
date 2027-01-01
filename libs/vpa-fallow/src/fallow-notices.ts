import type { mergeOutcomes } from "@r_masseater/vpa";
import { Array as Arr, Record as Rec, Schema, pipe } from "effect";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

/** @hime5 vpa-fallow.fallow-notices.diagnostic */
const Diagnostic = Schema.Struct({
  path: Schema.String,
  kind: Schema.String,
  message: Schema.String,
  pattern: Schema.optionalKey(Schema.String),
});

/** @hime5 vpa-fallow.fallow-notices.diagnostics */
export const Diagnostics = Diagnostic.pipe(Schema.Array, Schema.optionalKey);

/** @hime5 vpa-fallow.fallow-notices.threshold-override */
const ThresholdOverride = Schema.Struct({
  override_index: Schema.Finite,
  dimension: Schema.String,
  status: Schema.String,
});

/** @hime5 vpa-fallow.fallow-notices.threshold-overrides */
export const ThresholdOverrides = ThresholdOverride.pipe(Schema.Array, Schema.optionalKey);

/** @internal */
export type FallowDiagnostic = typeof Diagnostic.Type;

/** @internal */
export type FallowThresholdOverride = typeof ThresholdOverride.Type;

/** @hime5 vpa-fallow.fallow-notices.no-sources */
export const NO_SOURCES = "no-source-files-analyzed";

/** @hime5 vpa-fallow.fallow-notices.harmless-kinds */
const HARMLESS_KINDS: readonly string[] = [
  "boundaries-not-configured",
  "client-server-leak-no-client-roots",
  "coverage-auto-detected",
  "nested-project-root",
  "public-package-candidate",
  "rule-packs-not-configured",
];

/** @hime5 vpa-fallow.fallow-notices.idle-kinds */
const IDLE_KINDS: readonly string[] = [
  "circular-dependencies-allow-unmatched",
  "duplication-ignore-unmatched",
  "entry-pattern-redundant",
  "health-ignore-unmatched",
  "ignore-dependencies-entry-redundant",
  "ignore-dependencies-glob-unmatched",
  "ignore-exports-file-unmatched",
  "ignore-exports-name-unmatched",
  "ignore-findings-pattern-unmatched",
  "ignore-patterns-entry-redundant",
  "override-files-unmatched",
  "override-rule-ineffective",
];

/** @hime5 vpa-fallow.fallow-notices.unreported-kinds */
const UNREPORTED_KINDS: readonly string[] = [NO_SOURCES, ...HARMLESS_KINDS, ...IDLE_KINDS];

/** @hime5 vpa-fallow.fallow-notices.idle-statuses */
const IDLE_STATUSES: readonly string[] = ["no_match", "stale"];

/** @internal */
export const noteOfDiagnostic = ({ path, kind, message }: FallowDiagnostic): Finding => ({
  rule: kind,
  file: path,
  message,
});

/** @internal */
export const unseenInputs = (diagnostics: readonly FallowDiagnostic[]): readonly Finding[] =>
  pipe(
    diagnostics,
    Arr.filter(({ kind }) => !Arr.contains(UNREPORTED_KINDS, kind)),
    Arr.map(noteOfDiagnostic),
  );

/** @internal */
export const idleSettings = (
  diagnostics: readonly FallowDiagnostic[],
): readonly FallowDiagnostic[] =>
  pipe(
    diagnostics,
    Arr.filter(({ kind }) => Arr.contains(IDLE_KINDS, kind)),
  );

const limitsOf = ({ override_index, dimension }: FallowThresholdOverride): string =>
  `${String(override_index)} ${dimension}`;

/** @internal */
export const idleThresholds = (
  overrides: readonly FallowThresholdOverride[] = [],
): readonly FallowThresholdOverride[] =>
  pipe(
    overrides,
    Arr.groupBy(limitsOf),
    Rec.values,
    Arr.filter(Arr.every(({ status }) => Arr.contains(IDLE_STATUSES, status))),
    Arr.map(Arr.headNonEmpty),
  );
