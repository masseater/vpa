import { JSON_EXTENSION, SCRIPT_EXTENSIONS } from "@r_masseater/glossary";
import { publicEntriesOf } from "@r_masseater/kestrion";
import { readRawPackageJson } from "@r_masseater/kestrion/npm";
import { extensionOf } from "@r_masseater/quinvaro";
import { listGitFiles, toolFailed } from "@r_masseater/vpa";
import type { mergeOutcomes, defineTool, installAll } from "@r_masseater/vpa";
import { Array as Arr, Effect, FileSystem, Option, Path, Predicate, Schema, pipe } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import type { CheckResult, Problem } from "#attw-upstream/index.js";

import { attwModule } from "./attw-module.ts";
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

/** @hime5 vpa-attw.attw-check.manifest-glob */
const MANIFESTS = ":(glob)**/package.json";

/** @hime5 vpa-attw.attw-check.default-ignored-resolutions */
const DEFAULT_IGNORED_RESOLUTIONS = ["node10", "node16-cjs"];

/** @hime5 vpa-attw.attw-check.concurrency */
const CONCURRENCY = 1;

/** @hime5 vpa-attw.attw-check.typed-extensions */
const TYPED_EXTENSIONS: readonly string[] = [...SCRIPT_EXTENSIONS, JSON_EXTENSION];

/** @hime5 vpa-attw.attw-check.package */
interface PublicPackage {
  readonly directory: string;
  readonly manifest: string;
  readonly name: string;
  readonly untyped: readonly string[];
}

const isUntyped = (file: string): boolean =>
  Option.exists(extensionOf(file), (extension) => !Arr.contains(TYPED_EXTENSIONS, extension));

const publishedExportsOf = (raw: Readonly<Record<string, unknown>>): unknown =>
  pipe(
    Option.liftPredicate(raw["publishConfig"], Predicate.hasProperty("exports")),
    Option.match({
      onNone: () => raw["exports"],
      onSome: ({ exports: published }) => published,
    }),
  );

const untypedEntriesOf = (
  name: string,
  raw: Readonly<Record<string, unknown>>,
): readonly string[] =>
  pipe(
    publicEntriesOf({ name, exports: publishedExportsOf(raw) }),
    Arr.filter(({ targets }) =>
      pipe(
        targets,
        Arr.every(({ file }) => isUntyped(file)),
      ),
    ),
    Arr.map(({ subpath }) => subpath),
  );

const isPublishable = (raw: Readonly<Record<string, unknown>>): boolean =>
  raw["private"] !== true && Predicate.isString(raw["version"]);

const publicPackagesOf = (
  root: string,
): Effect.Effect<readonly PublicPackage[], ToolError, ToolServices> =>
  Effect.gen(function* packages() {
    const path = yield* Path.Path;
    const manifests = yield* listGitFiles(root, [MANIFESTS]);
    const read = yield* Effect.forEach(
      manifests,
      (manifest) =>
        readRawPackageJson(path.dirname(path.join(root, manifest))).pipe(
          Effect.map((raw) =>
            pipe(
              Option.liftPredicate(raw, isPublishable),
              Option.flatMap((value) => Option.liftPredicate(value["name"], Predicate.isString)),
              Option.map((name): PublicPackage => ({
                directory: path.dirname(path.join(root, manifest)),
                manifest,
                name,
                untyped: untypedEntriesOf(name, raw),
              })),
            ),
          ),
          Effect.orElseSucceed(() => Option.none<PublicPackage>()),
        ),
      { concurrency: CONCURRENCY },
    );
    return Arr.getSomes(read);
  });

/** @hime5 vpa-attw.attw-check.packed-file */
const PackedFile = Schema.Struct({ filename: Schema.String });

/** @hime5 vpa-attw.attw-check.pack-output */
const PackOutput = Schema.Union([PackedFile, Schema.Tuple([PackedFile])]).pipe(
  Schema.fromJsonString,
);

/** @hime5 vpa-attw.attw-check.without-scripts */
const WITHOUT_SCRIPTS = {
  npm_config_ignore_scripts: "true",
  pnpm_config_ignore_scripts: "true",
};

const packedFileIn = (output: typeof PackOutput.Type): typeof PackedFile.Type => {
  if ("filename" in output) {
    return output;
  }
  return Arr.headNonEmpty(output);
};

const packed = (
  directory: string,
  staging: string,
): Effect.Effect<Uint8Array, ToolError, ToolServices> =>
  Effect.gen(function* pack() {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const output = yield* spawner.string(
      ChildProcess.make("vp", ["pm", "pack", "--json", "--pack-destination", staging], {
        cwd: directory,
        env: WITHOUT_SCRIPTS,
        extendEnv: true,
      }),
    );
    const written = yield* Schema.decodeEffect(PackOutput)(output).pipe(
      Effect.mapError(toolFailed("vp pm pack")),
    );
    return yield* fs.readFile(path.resolve(staging, packedFileIn(written).filename));
  });

const problemsOf = (result: CheckResult): readonly Problem[] => {
  if ("problems" in result) {
    return result.problems;
  }
  return [];
};

const fieldOf = (problem: Problem, key: string): Option.Option<string> =>
  pipe(
    Option.liftPredicate(problem, Predicate.hasProperty(key)),
    Option.map((found) => found[key]),
    Option.filter(Predicate.isString),
  );

const messageOf = (problem: Problem): string =>
  Arr.match(Arr.getSomes([fieldOf(problem, "entrypoint"), fieldOf(problem, "resolutionKind")]), {
    onEmpty: () => problem.kind,
    onNonEmpty: (detail) => `${problem.kind} (${Arr.join(detail, " ")})`,
  });

const problemFinding =
  (manifest: string) =>
  (problem: Problem): Finding => ({
    rule: `attw/${problem.kind}`,
    file: manifest,
    message: messageOf(problem),
  });

const wantedIn =
  (settings: Settings) =>
  (problem: Problem): boolean =>
    !Arr.contains(settings.ignoreProblems ?? [], problem.kind) &&
    !Option.exists(fieldOf(problem, "resolutionKind"), (kind) =>
      Arr.contains(settings.ignoreResolutions ?? DEFAULT_IGNORED_RESOLUTIONS, kind),
    );

/** @internal */
export const attwCheck = ({
  root,
  settings,
}: ToolContext): Effect.Effect<Outcome, ToolError, ToolServices> =>
  Effect.gen(function* check() {
    const fs = yield* FileSystem.FileSystem;
    const staging = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-attw-" });
    const packages = yield* publicPackagesOf(root);
    const findings = yield* Effect.forEach(
      packages,
      (entry) =>
        packed(entry.directory, staging).pipe(
          Effect.flatMap((tarball) =>
            Effect.tryPromise({
              try: () =>
                attwModule.checkPackage(tarball, { excludeEntrypoints: [...entry.untyped] }),
              catch: toolFailed("attw"),
            }),
          ),
          Effect.map((result) =>
            pipe(
              problemsOf(result),
              Arr.filter(wantedIn(settings)),
              Arr.map(problemFinding(entry.manifest)),
            ),
          ),
        ),
      { concurrency: CONCURRENCY },
    );
    return { files: packages.length, findings: Arr.flatten(findings) };
  }).pipe(Effect.scoped);
