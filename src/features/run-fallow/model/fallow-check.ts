import { Effect, FileSystem, Option, Path, Schema, Array as Arr, pipe } from "effect";

import type { CheckError, CheckServices } from "#/entities/check/index.ts";
import { withSection } from "#/entities/check/index.ts";
import type { FallowConfig } from "#/shared/config/index.ts";
import { toolFailed } from "#/shared/lib/errors.ts";
import { runCaptured } from "#/shared/lib/process.ts";
import type { Captured } from "#/shared/lib/process.ts";
import { mergeReports } from "#/shared/lib/report.ts";
import type { Finding, Report } from "#/shared/lib/report.ts";

const SARIF = ["--quiet", "--format", "sarif"];

const RUNS: readonly (readonly string[])[] = [
  ["--skip", "dupes", "--fail-on-issues", ...SARIF],
  ["dead-code", "--no-production", "--fail-on-issues", ...SARIF],
  ["dupes", "--fail-on-issues", ...SARIF],
  ["security", "--fail-on-issues", ...SARIF],
];

const FAILING_LEVELS: readonly string[] = ["error", "warning"];

const Region = Schema.Struct({
  startLine: Schema.optionalKey(Schema.Finite),
  startColumn: Schema.optionalKey(Schema.Finite),
});

const ArtifactLocation = Schema.Struct({ uri: Schema.String });

const PhysicalLocation = Schema.Struct({
  artifactLocation: Schema.optionalKey(ArtifactLocation),
  region: Schema.optionalKey(Region),
});

const Location = Schema.Struct({ physicalLocation: Schema.optionalKey(PhysicalLocation) });

const Locations = Location.pipe(Schema.Array, Schema.optionalKey);

const Message = Schema.Struct({ text: Schema.String });

const Result = Schema.Struct({
  ruleId: Schema.String,
  level: Schema.optionalKey(Schema.String),
  message: Message,
  locations: Locations,
});

type SarifResult = typeof Result.Type;

type Physical = typeof PhysicalLocation.Type;

const Run = Schema.Struct({ results: Schema.Array(Result) });

const Sarif = Schema.Struct({ runs: Schema.Array(Run) });

const decodeSarif = Schema.decodeUnknownEffect(Schema.fromJsonString(Sarif));

const ROOT = ".";
const UNSET_LEVEL = "warning";

const physicalOf = (result: SarifResult): Physical =>
  pipe(
    Option.fromUndefinedOr(result.locations),
    Option.flatMap(Arr.head),
    Option.flatMap(({ physicalLocation }) => Option.fromUndefinedOr(physicalLocation)),
    Option.getOrElse((): Physical => ({})),
  );

const findingOf = (result: SarifResult): Finding => {
  const { artifactLocation, region = {} } = physicalOf(result);
  return {
    rule: result.ruleId,
    file: pipe(
      Option.fromUndefinedOr(artifactLocation),
      Option.map(({ uri }) => uri),
      Option.getOrElse(() => ROOT),
    ),
    line: region.startLine,
    column: region.startColumn,
    message: result.message.text,
  };
};

const fails = (result: SarifResult): boolean =>
  Arr.contains(FAILING_LEVELS, result.level ?? UNSET_LEVEL);

const commandOf = (args: readonly string[]): string => `fallow ${Arr.join(args, " ")}`;

const silentFailure = (args: readonly string[]): Finding => ({
  rule: "exit-code",
  file: ROOT,
  message: `${commandOf(args)} failed without reporting a finding. Run it by hand to see why.`,
});

const reportOfResults =
  (args: readonly string[], captured: Captured) =>
  (results: readonly SarifResult[]): Report => {
    const findings = pipe(
      results,
      Arr.map((result) => findingOf(result)),
    );
    if (!captured.valid && Arr.isReadonlyArrayEmpty(findings)) {
      return { valid: false, findings: [silentFailure(args)] };
    }
    const failing = pipe(
      results,
      Arr.some((result) => fails(result)),
    );
    return { valid: captured.valid && !failing, findings };
  };

const reportOfRun =
  (args: readonly string[]) =>
  (captured: Captured): Effect.Effect<Report, CheckError> =>
    decodeSarif(captured.output).pipe(
      Effect.mapBoth({
        onFailure: () => toolFailed("fallow")(`${commandOf(args)} printed no SARIF.`),
        onSuccess: (sarif) =>
          pipe(
            sarif.runs,
            Arr.flatMap((run) => run.results),
            reportOfResults(args, captured),
          ),
      }),
    );

const runFallow = (
  config: FallowConfig,
  root: string,
): Effect.Effect<Report, CheckError, CheckServices> =>
  Effect.gen(function* fallow() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const directory = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-fallow-" });
    const configFile = path.join(directory, ".fallowrc.json");
    const configText = yield* Schema.encodeUnknownEffect(Schema.fromJsonString(Schema.Unknown))(
      config,
    ).pipe(Effect.orDie);
    yield* fs.writeFileString(configFile, configText);
    const reports = yield* Effect.forEach(
      RUNS,
      (args) =>
        runCaptured({
          root,
          file: "fallow",
          args: [...args, "-c", configFile],
          output: "stdout",
        }).pipe(Effect.flatMap(reportOfRun(args))),
      { concurrency: 1 },
    );
    return mergeReports(reports);
  }).pipe(Effect.scoped);

/** @internal */
export const fallowCheck = withSection("fallow", (config, { root }) => runFallow(config, root));
