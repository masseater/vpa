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

/** @hime5 vpa-fallow.fallow-check.level */
const Level = Schema.optionalKey(Schema.String);

/** @hime5 vpa-fallow.fallow-check.advisory-levels */
const ADVISORY_LEVELS: readonly string[] = ["warning", "note"];

/** @hime5 vpa-fallow.fallow-check.result */
const Result = Schema.Struct({
  ruleId: Schema.String,
  level: Level,
  message: Message,
  locations: Locations,
});

type SarifResult = typeof Result.Type;

type Physical = typeof PhysicalLocation.Type;

/** @hime5 vpa-fallow.fallow-check.notification */
const Notification = Schema.Struct({
  message: Message,
  properties: Schema.Struct({
    reasonCode: Schema.NullOr(Schema.String),
    actions: Schema.Array(Schema.String),
  }),
});

type SarifNotification = typeof Notification.Type;

/** @hime5 vpa-fallow.fallow-check.notifications */
const Notifications = Notification.pipe(Schema.Array, Schema.optionalKey);

/** @hime5 vpa-fallow.fallow-check.invocation */
const Invocation = Schema.Struct({ toolExecutionNotifications: Notifications });

/** @hime5 vpa-fallow.fallow-check.invocations */
const Invocations = Invocation.pipe(Schema.Array, Schema.optionalKey);

/** @hime5 vpa-fallow.fallow-check.run */
const Run = Schema.Struct({ results: Schema.Array(Result), invocations: Invocations });

type SarifRun = typeof Run.Type;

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

const failsTheRun = ({ level = "error" }: SarifResult): boolean =>
  !Arr.contains(ADVISORY_LEVELS, level);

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

/** @hime5 vpa-fallow.fallow-check.partial-analysis */
const PARTIAL_ANALYSIS = "partial-analysis";

const findingOfNotification = ({ message, properties }: SarifNotification): Finding => ({
  rule: pipe(
    Option.fromNullOr(properties.reasonCode),
    Option.getOrElse(() => PARTIAL_ANALYSIS),
  ),
  file: ROOT,
  message: Arr.join([message.text, ...properties.actions], " "),
});

const notificationsOf = ({ invocations = [] }: SarifRun): readonly SarifNotification[] =>
  pipe(
    invocations,
    Arr.flatMap(({ toolExecutionNotifications = [] }) => toolExecutionNotifications),
  );

const failureFindings =
  (args: readonly string[]) =>
  (runs: readonly SarifRun[]): readonly Finding[] => {
    const results = pipe(
      runs,
      Arr.flatMap((found) => found.results),
    );
    const causes: readonly (readonly Finding[])[] = [
      pipe(
        results,
        Arr.filter(failsTheRun),
        Arr.map((result) => findingOf(result)),
      ),
      pipe(
        runs,
        Arr.flatMap(notificationsOf),
        Arr.map((notification) => findingOfNotification(notification)),
      ),
      pipe(
        results,
        Arr.map((result) => findingOf(result)),
      ),
    ];
    return pipe(
      causes,
      Arr.findFirst(Arr.isReadonlyArrayNonEmpty),
      Option.getOrElse(() => [silentFailure(args)]),
    );
  };

const reportOfRuns =
  (args: readonly string[], passed: boolean) =>
  (runs: readonly SarifRun[]): Outcome => {
    if (passed) {
      return { findings: [] };
    }
    return { findings: failureFindings(args)(runs) };
  };

const reportOfRun =
  (args: readonly string[]) =>
  ({ passed, sarif }: Ran): Effect.Effect<Outcome, ToolError> =>
    decodeSarif(sarif).pipe(
      Effect.mapBoth({
        onFailure: () => toolFailed("fallow")(`${commandOf(args)} printed no SARIF.`),
        onSuccess: ({ runs }) => reportOfRuns(args, passed)(runs),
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
