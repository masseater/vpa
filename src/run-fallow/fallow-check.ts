import { captured } from "@r_masseater/node-repo/process";
import type { Captured } from "@r_masseater/node-repo/process";
import { Effect, FileSystem, Option, Path, Schema, Array as Arr, pipe } from "effect";

import type { CheckError, CheckServices } from "#/check/index.ts";
import { withSection } from "#/check/index.ts";
import type { FallowConfig } from "#/config/index.ts";
import { toolFailed } from "#/errors.ts";
import { mergeReports } from "#/report.ts";
import type { Finding, Report } from "#/report.ts";

/**
 * Flags that make fallow print only SARIF output.
 * @hime5 vite-plus-adopt.fallow-check.sarif-flags
 */
const SARIF = ["--quiet", "--format", "sarif"];

/**
 * Arguments of each fallow run of the check: the main analysis, dead code including dev files,
 * duplicates and security.
 * @hime5 vite-plus-adopt.fallow-check.runs
 */
const RUNS: readonly (readonly string[])[] = [
  ["--skip", "dupes", "--fail-on-issues", ...SARIF],
  ["dead-code", "--no-production", "--fail-on-issues", ...SARIF],
  ["dupes", "--fail-on-issues", ...SARIF],
  ["security", "--fail-on-issues", ...SARIF],
];

/** Line and column where a SARIF finding starts. */
const Region = Schema.Struct({
  startLine: Schema.optionalKey(Schema.Finite),
  startColumn: Schema.optionalKey(Schema.Finite),
});

/** File a SARIF finding is in. */
const ArtifactLocation = Schema.Struct({ uri: Schema.String });

/** File and region of a SARIF finding. */
const PhysicalLocation = Schema.Struct({
  artifactLocation: Schema.optionalKey(ArtifactLocation),
  region: Schema.optionalKey(Region),
});

/** Place of a SARIF finding. */
const Location = Schema.Struct({ physicalLocation: Schema.optionalKey(PhysicalLocation) });

/** Optional places of a SARIF finding. */
const Locations = Location.pipe(Schema.Array, Schema.optionalKey);

/** Text explaining a SARIF finding. */
const Message = Schema.Struct({ text: Schema.String });

/** Single finding in fallow's SARIF output. */
const Result = Schema.Struct({
  ruleId: Schema.String,
  message: Message,
  locations: Locations,
});

/** Decoded finding of fallow's SARIF output. */
type SarifResult = typeof Result.Type;

/** Decoded file and region of a finding. */
type Physical = typeof PhysicalLocation.Type;

/** SARIF run holding fallow's findings. */
const Run = Schema.Struct({ results: Schema.Array(Result) });

/** Whole SARIF document fallow prints. */
const Sarif = Schema.Struct({ runs: Schema.Array(Run) });

/** Parses fallow's printed SARIF JSON. */
const decodeSarif = Schema.decodeUnknownEffect(Schema.fromJsonString(Sarif));

/**
 * File a finding is reported on when it names none.
 * @hime5 vite-plus-adopt.fallow-check.root
 */
const ROOT = ".";

/** Gives the first place of a finding, or an empty one. */
const physicalOf = (result: SarifResult): Physical =>
  pipe(
    Option.fromUndefinedOr(result.locations),
    Option.flatMap(Arr.head),
    Option.flatMap(({ physicalLocation }) => Option.fromUndefinedOr(physicalLocation)),
    Option.getOrElse((): Physical => ({})),
  );

/** Turns a SARIF finding into a report finding. */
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

/** Command line of a fallow run, for messages. */
const commandOf = (args: readonly string[]): string => `fallow ${Arr.join(args, " ")}`;

/** Finding reported when fallow failed but printed no finding. */
const silentFailure = (args: readonly string[]): Finding => ({
  rule: "exit-code",
  file: ROOT,
  message: `${commandOf(args)} failed without reporting a finding. Run it by hand to see why.`,
});

/** Builds a run's report from its exit status and findings. */
const reportOfResults =
  (args: readonly string[], run: Captured) =>
  (results: readonly SarifResult[]): Report => {
    if (run.valid) {
      return { valid: true, findings: [] };
    }
    const findings = pipe(
      results,
      Arr.map((result) => findingOf(result)),
    );
    if (Arr.isReadonlyArrayEmpty(findings)) {
      return { valid: false, findings: [silentFailure(args)] };
    }
    return { valid: false, findings };
  };

/** Reads a captured fallow run into a report, failing when it printed no SARIF. */
const reportOfRun =
  (args: readonly string[]) =>
  (ran: Captured): Effect.Effect<Report, CheckError> =>
    decodeSarif(ran.output).pipe(
      Effect.mapBoth({
        onFailure: () => toolFailed("fallow")(`${commandOf(args)} printed no SARIF.`),
        onSuccess: (sarif) =>
          pipe(
            sarif.runs,
            Arr.flatMap((run) => run.results),
            reportOfResults(args, ran),
          ),
      }),
    );

/**
 * Writes the fallow config to a temporary file and runs every fallow pass in turn, merging their
 * reports.
 */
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
        captured({
          cwd: root,
          command: "fallow",
          args: [...args, "-c", configFile],
          output: "stdout",
        }).pipe(Effect.flatMap(reportOfRun(args))),
      { concurrency: 1 },
    );
    return mergeReports(reports);
  }).pipe(Effect.scoped);

/**
 * Check of the fallow section that runs fallow over the repository.
 * @internal
 */
export const fallowCheck = withSection("fallow", (config, { root }) => runFallow(config, root));
