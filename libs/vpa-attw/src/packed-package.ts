import { parent, toPosix, withoutPrefix } from "@r_masseater/quinvaro";
import { toolFailed } from "@r_masseater/vpa";
import type { defineTool, installAll, mergeOutcomes } from "@r_masseater/vpa";
import { attempt } from "@r_masseater/vpa/download";
import { Array as Arr, Effect, FileSystem, Option, Path, Schema, Stream, pipe } from "effect";
import { ChildProcess } from "effect/process";

import type { Analysis, CheckResult } from "#attw-upstream/types.js";

import type { Checked, Place, Reported } from "./attw-findings.ts";
import { entryPointsOf } from "./entry-points.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @hime5 vpa-attw.packed-package.success */
const SUCCESS = 0;

/** @hime5 vpa-attw.packed-package.without-scripts */
const WITHOUT_SCRIPTS = {
  npm_config_ignore_scripts: "true",
  pnpm_config_ignore_scripts: "true",
};

/** @hime5 vpa-attw.packed-package.manifest */
const ManifestSchema = Schema.Record(Schema.String, Schema.Unknown).pipe(Schema.fromJsonString);

/** @hime5 vpa-attw.packed-package.packed-elsewhere */
const PackedElsewhereSchema = Schema.Struct({
  publishConfig: Schema.Struct({ directory: Schema.String }),
});

/** @hime5 vpa-attw.packed-package.packed */
interface Packed extends Pick<Checked, "textOf"> {
  readonly root: string;
  readonly manifest: string;
  readonly directory: string;
}

const attwFailed = toolFailed("attw");

const isAnalysis = (result: CheckResult): result is Analysis => result.types !== false;

/** @internal */
export const tarballOf = (directory: string): Effect.Effect<Uint8Array, ToolError, ToolServices> =>
  Effect.gen(function* pack() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const staging = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-attw-" });
    const packing = yield* ChildProcess.make("vp", ["pm", "pack", "--pack-destination", staging], {
      cwd: directory,
      env: WITHOUT_SCRIPTS,
      extendEnv: true,
      stdin: "ignore",
    });
    const printed = yield* packing.all.pipe(Stream.decodeText, Stream.mkString);
    const code = yield* packing.exitCode;
    const written = yield* fs.readDirectory(staging);
    const tarball = yield* Effect.fromOption(
      pipe(
        Arr.head(written),
        Option.filter(() => Number(code) === SUCCESS),
      ),
    ).pipe(
      Effect.mapError(() => toolFailed("vp pm pack")(`exit code ${String(code)}\n${printed}`)),
    );
    return yield* fs.readFile(path.join(staging, tarball));
  }).pipe(Effect.scoped);

/** @internal */
export const checkedTarball = (tarball: Uint8Array): Effect.Effect<Checked, ToolError> =>
  Effect.gen(function* check() {
    const upstream = yield* attempt("attw")(() => import("#attw-upstream/index.js"));
    const { problemKindInfo } = yield* attempt("attw")(() => import("#attw-upstream/problems.js"));
    const held = yield* Effect.try({
      try: () => upstream.createPackageFromTarballData(tarball),
      catch: attwFailed,
    });
    const directory = `/node_modules/${held.packageName}/`;
    const manifest = yield* Schema.decodeEffect(ManifestSchema)(
      held.readFile(`${directory}package.json`),
    );
    const files = pipe(held.listFiles(directory), Arr.map(withoutPrefix(directory)));
    const entryPoints = entryPointsOf({ manifest, files });
    const analysis = yield* attempt("attw")(() =>
      upstream.checkPackage(held.mergedWithTypes(held), {
        excludeEntrypoints: [...entryPoints.withoutCode],
      }),
    ).pipe(
      Effect.filterOrFail(isAnalysis, () => attwFailed("it did not look at the entry points")),
    );
    return {
      analysis,
      entryPoints,
      explanations: problemKindInfo,
      textOf: (file) => held.readFile(`${directory}${file}`),
    };
  });

/** @internal */
export const packedDirectoryOf = (manifest: Readonly<Record<string, unknown>>): string =>
  pipe(
    Schema.decodeUnknownOption(PackedElsewhereSchema)(manifest),
    Option.match({
      onNone: () => "",
      onSome: ({ publishConfig }) => publishConfig.directory,
    }),
  );

const placeOnDisk =
  ({ root, manifest, directory, textOf }: Packed) =>
  (place: Place): Effect.Effect<Place, never, ToolServices> =>
    Effect.gen(function* find() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const file = toPosix(path.join(parent(manifest), directory, place.file));
      const text = yield* fs.readFileString(path.join(root, file)).pipe(Effect.option);
      return pipe(
        text,
        Option.filter((held) => held === textOf(place.file)),
        Option.as({ ...place, file }),
        Option.getOrElse(() => ({ file: manifest })),
      );
    });

/** @internal */
export const onDisk =
  (packed: Packed) =>
  ({ rule, message, place }: Reported): Effect.Effect<Finding, never, ToolServices> =>
    Effect.gen(function* point() {
      const at = yield* Option.match(place, {
        onNone: () => Effect.succeed({ file: packed.manifest }),
        onSome: placeOnDisk(packed),
      });
      return { ...at, rule, message };
    });
