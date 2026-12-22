import { run } from "@r_masseater/node-repo/process";
import { mergeOutcomes, toolFailed } from "@r_masseater/vpa";
import type { defineTool, installAll } from "@r_masseater/vpa";
import { Effect, FileSystem, Option, Path, Schema, Array as Arr, pipe } from "effect";

import type { Settings } from "./settings.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type Outcome = ReturnType<typeof mergeOutcomes>;

type ToolContext = Parameters<
  NonNullable<Parameters<typeof defineTool<string, Settings, unknown>>[0]["check"]>
>[0];

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @hime5 vpa-fallow.fallow-check.ran */
type Ran = Readonly<{ passed: boolean; sarif: string }>;

/** @hime5 vpa-fallow.fallow-check.not-found */
const NOT_FOUND = 127;

/** @hime5 vpa-fallow.fallow-check.sarif-flags */
const SARIF = ["--quiet", "--format", "sarif"];

/** @hime5 vpa-fallow.fallow-check.runs */
const RUNS: readonly (readonly string[])[] = [
  ["--skip", "dupes", "--fail-on-issues", ...SARIF],
  ["dead-code", "--no-production", "--fail-on-issues", ...SARIF],
  ["dupes", "--fail-on-issues", ...SARIF],
  ["security", "--fail-on-issues", ...SARIF],
];

/** @hime5 vpa-fallow.fallow-check.region */
const Region = Schema.Struct({
  startLine: Schema.optionalKey(Schema.Finite),
  startColumn: Schema.optionalKey(Schema.Finite),
});

/** @hime5 vpa-fallow.fallow-check.artifact-location */
const ArtifactLocation = Schema.Struct({ uri: Schema.String });

/** @hime5 vpa-fallow.fallow-check.physical-location */
const PhysicalLocation = Schema.Struct({
  artifactLocation: Schema.optionalKey(ArtifactLocation),
  region: Schema.optionalKey(Region),
});

/** @hime5 vpa-fallow.fallow-check.location */
const Location = Schema.Struct({ physicalLocation: Schema.optionalKey(PhysicalLocation) });

/** @hime5 vpa-fallow.fallow-check.locations */
const Locations = Location.pipe(Schema.Array, Schema.optionalKey);

/** @hime5 vpa-fallow.fallow-check.message */
const Message = Schema.Struct({ text: Schema.String });

/** @hime5 vpa-fallow.fallow-check.result */
const Result = Schema.Struct({
  ruleId: Schema.String,
  message: Message,
  locations: Locations,
});

type SarifResult = typeof Result.Type;

type Physical = typeof PhysicalLocation.Type;

/** @hime5 vpa-fallow.fallow-check.run */
const Run = Schema.Struct({ results: Schema.Array(Result) });

/** @hime5 vpa-fallow.fallow-check.sarif */
const Sarif = Schema.Struct({ runs: Schema.Array(Run) });

const decodeSarif = Schema.decodeUnknownEffect(Schema.fromJsonString(Sarif));

/** @hime5 vpa-fallow.fallow-check.root */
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

/** @hime5 vpa-fallow.fallow-check.not-installed */
const NOT_INSTALLED: Outcome = {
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
  (args: readonly string[], passed: boolean) =>
  (results: readonly SarifResult[]): Outcome => {
    if (passed) {
      return { findings: [] };
    }
    const findings = pipe(
      results,
      Arr.map((result) => findingOf(result)),
    );
    if (Arr.isReadonlyArrayEmpty(findings)) {
      return { findings: [silentFailure(args)] };
    }
    return { findings };
  };

const reportOfRun =
  (args: readonly string[]) =>
  ({ passed, sarif }: Ran): Effect.Effect<Outcome, ToolError> =>
    decodeSarif(sarif).pipe(
      Effect.mapBoth({
        onFailure: () => toolFailed("fallow")(`${commandOf(args)} printed no SARIF.`),
        onSuccess: ({ runs }) =>
          pipe(
            runs,
            Arr.flatMap(({ results }) => results),
            reportOfResults(args, passed),
          ),
      }),
    );

const runFallow = (
  config: Settings,
  root: string,
): Effect.Effect<Outcome, ToolError, ToolServices> =>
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
        run("fallow", [...args, "-c", configFile], { cwd: root }).pipe(
          Effect.map((sarif): Ran => ({ passed: true, sarif })),
          Effect.catchIf(
            ({ code }) => code !== NOT_FOUND,
            ({ output }) => Effect.succeed({ passed: false, sarif: output }),
          ),
          Effect.flatMap(reportOfRun(args)),
        ),
      { concurrency: 1 },
    );
    return mergeOutcomes(reports);
  }).pipe(
    Effect.scoped,
    Effect.catchTag("CommandFailed", () => Effect.succeed(NOT_INSTALLED)),
  );

/** @internal */
export const fallowCheck = ({
  root,
  settings,
}: ToolContext): Effect.Effect<Outcome, ToolError, ToolServices> => runFallow(settings, root);
