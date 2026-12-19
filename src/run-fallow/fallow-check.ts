import { captured } from "@r_masseater/node-repo/process";
import type { Captured } from "@r_masseater/node-repo/process";
import { Effect, FileSystem, Option, Path, Schema, Array as Arr, pipe } from "effect";

import type { CheckError, CheckServices } from "#/check/index.ts";
import { withSection } from "#/check/index.ts";
import type { FallowConfig } from "#/config/index.ts";
import { toolFailed } from "#/errors.ts";
import { mergeReports } from "#/report.ts";
import type { Finding, Report } from "#/report.ts";

/** @hime5 vite-plus-adopt.fallow-check.sarif-flags */
const SARIF = ["--quiet", "--format", "sarif"];

/** @hime5 vite-plus-adopt.fallow-check.runs */
const RUNS: readonly (readonly string[])[] = [
  ["--skip", "dupes", "--fail-on-issues", ...SARIF],
  ["dead-code", "--no-production", "--fail-on-issues", ...SARIF],
  ["dupes", "--fail-on-issues", ...SARIF],
  ["security", "--fail-on-issues", ...SARIF],
];

/** @hime5 vite-plus-adopt.fallow-check.region */
const Region = Schema.Struct({
  startLine: Schema.optionalKey(Schema.Finite),
  startColumn: Schema.optionalKey(Schema.Finite),
});

/** @hime5 vite-plus-adopt.fallow-check.artifact-location */
const ArtifactLocation = Schema.Struct({ uri: Schema.String });

/** @hime5 vite-plus-adopt.fallow-check.physical-location */
const PhysicalLocation = Schema.Struct({
  artifactLocation: Schema.optionalKey(ArtifactLocation),
  region: Schema.optionalKey(Region),
});

/** @hime5 vite-plus-adopt.fallow-check.location */
const Location = Schema.Struct({ physicalLocation: Schema.optionalKey(PhysicalLocation) });

/** @hime5 vite-plus-adopt.fallow-check.locations */
const Locations = Location.pipe(Schema.Array, Schema.optionalKey);

/** @hime5 vite-plus-adopt.fallow-check.message */
const Message = Schema.Struct({ text: Schema.String });

/** @hime5 vite-plus-adopt.fallow-check.result */
const Result = Schema.Struct({
  ruleId: Schema.String,
  message: Message,
  locations: Locations,
});

type SarifResult = typeof Result.Type;

type Physical = typeof PhysicalLocation.Type;

/** @hime5 vite-plus-adopt.fallow-check.run */
const Run = Schema.Struct({ results: Schema.Array(Result) });

/** @hime5 vite-plus-adopt.fallow-check.sarif */
const Sarif = Schema.Struct({ runs: Schema.Array(Run) });

const decodeSarif = Schema.decodeUnknownEffect(Schema.fromJsonString(Sarif));

/** @hime5 vite-plus-adopt.fallow-check.root */
const ROOT = ".";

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

const commandOf = (args: readonly string[]): string => `fallow ${Arr.join(args, " ")}`;

const silentFailure = (args: readonly string[]): Finding => ({
  rule: "exit-code",
  file: ROOT,
  message: `${commandOf(args)} failed without reporting a finding. Run it by hand to see why.`,
});

/** @hime5 vite-plus-adopt.fallow-check.not-installed */
const NOT_INSTALLED: Report = {
  valid: false,
  findings: [
    {
      rule: "not-installed",
      file: "package.json",
      message:
        "fallow is not installed. Add fallow to the root devDependencies and run vp install.",
    },
  ],
};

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
  }).pipe(
    Effect.scoped,
    Effect.catchReason("PlatformError", "NotFound", () => Effect.succeed(NOT_INSTALLED)),
  );

/** @internal */
export const fallowCheck = withSection("fallow", (config, { root }) => runFallow(config, root));
