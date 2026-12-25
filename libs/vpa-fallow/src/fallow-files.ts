import { PACKAGE_JSON_FILE, PNPM_WORKSPACE_FILE } from "@r_masseater/glossary";
import type { defineTool, installAll } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, Schema, pipe } from "effect";

import { launched, placeFor, unreadable } from "./fallow-launch.ts";
import type { Launch } from "./fallow-launch.ts";
import { EVERY_FILE } from "./fallow-report.ts";

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @hime5 vpa-fallow.fallow-files.listing */
const LISTING = ["list", "--files", "--workspaces", EVERY_FILE];

/** @hime5 vpa-fallow.fallow-files.workspace */
const Workspace = Schema.Struct({ path: Schema.String });

/** @hime5 vpa-fallow.fallow-files.listed */
const Listed = Schema.Struct({
  files: Schema.Array(Schema.String),
  workspaces: Schema.Array(Workspace),
});

const decodeListed = Schema.decodeUnknownOption(Schema.fromJsonString(Listed));

const reportedIn = ({ files, workspaces }: typeof Listed.Type): readonly string[] => [
  ...files,
  PNPM_WORKSPACE_FILE,
  PACKAGE_JSON_FILE,
  ...pipe(
    workspaces,
    Arr.map(({ path }) => `${path}/${PACKAGE_JSON_FILE}`),
  ),
];

/** @internal */
export const analyzedFiles = (
  launch: Launch,
): Effect.Effect<readonly string[], ToolError, ToolServices> =>
  Effect.gen(function* analyzed() {
    const place = yield* placeFor(launch);
    const shape = ["--quiet", "--format", "json", "--config", place.configFile];
    const { code, printed } = yield* launched(place, [...LISTING, ...shape]);
    return yield* pipe(
      decodeListed(printed),
      Option.map(reportedIn),
      Effect.fromOption,
      Effect.mapError(() => unreadable({ args: LISTING, code, said: printed })),
    );
  }).pipe(Effect.scoped);
