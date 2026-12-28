import { run } from "@r_masseater/node-repo/process";
import { toolFailed } from "@r_masseater/vpa";
import type { installAll } from "@r_masseater/vpa";
import {
  Array as Arr,
  Boolean as Bool,
  Effect,
  Match,
  Option,
  Schema,
  String as Str,
  pipe,
} from "effect";
import type { ChildProcessSpawner } from "effect/process";

type ToolError = Effect.Error<typeof installAll>;

/** @hime5 vpa-lintframe.cargo.artifact */
const ArtifactSchema = Schema.Struct({
  reason: Schema.Literal("compiler-artifact"),
  manifest_path: Schema.String,
  target: Schema.Struct({ kind: Schema.Array(Schema.String) }),
  filenames: Schema.Array(Schema.String),
});

/** @hime5 vpa-lintframe.cargo.message */
const MessageSchema = Schema.fromJsonString(Schema.Unknown);

/** @hime5 vpa-lintframe.cargo.dynamic-lookup */
const DYNAMIC_LOOKUP = ["--", "-C", "link-arg=-undefined", "-C", "link-arg=dynamic_lookup"];

/** @hime5 vpa-lintframe.cargo.optimized-dependencies */
const OPTIMIZED_DEPENDENCIES = ["--config", 'profile.dev.package."*".opt-level=3'];

/** @hime5 vpa-lintframe.cargo.crate-build */
export interface CrateBuild {
  readonly manifest: string;
  readonly release: boolean;
}

const argumentsOf = ({ manifest, release }: CrateBuild): readonly string[] => [
  ...Match.value(process.platform).pipe(
    Match.when("darwin", () => ["rustc", "--lib", "--crate-type", "cdylib"]),
    Match.orElse(() => ["build", "--lib"]),
  ),
  "--manifest-path",
  manifest,
  "--message-format=json-render-diagnostics",
  ...Bool.match(release, { onFalse: () => OPTIMIZED_DEPENDENCIES, onTrue: () => ["--release"] }),
  ...Match.value(process.platform).pipe(
    Match.when("darwin", () => DYNAMIC_LOOKUP),
    Match.orElse(() => []),
  ),
];

const artifactOf =
  (manifest: string) =>
  (line: string): Option.Option<string> =>
    pipe(
      Schema.decodeOption(MessageSchema)(line),
      Option.flatMap(Schema.decodeUnknownOption(ArtifactSchema)),
      Option.filter(
        (artifact) =>
          artifact.manifest_path === manifest && Arr.contains(artifact.target.kind, "cdylib"),
      ),
      Option.flatMap((artifact) => Arr.head(artifact.filenames)),
    );

/** @internal */
export const buildCrate = (
  build: CrateBuild,
): Effect.Effect<string, ToolError, ChildProcessSpawner.ChildProcessSpawner> =>
  run("cargo", argumentsOf(build)).pipe(
    Effect.flatMap((output) =>
      pipe(
        Str.split(output, "\n"),
        Arr.map(artifactOf(build.manifest)),
        Arr.getSomes,
        Arr.last,
        Effect.fromOption,
        Effect.mapError(() => toolFailed("cargo")(`${build.manifest} built no cdylib`)),
      ),
    ),
  );
