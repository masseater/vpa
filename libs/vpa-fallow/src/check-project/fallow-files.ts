import { PACKAGE_JSON_FILE, PNPM_WORKSPACE_FILE } from "@r_masseater/glossary";
import type { defineTool, installAll } from "@r_masseater/vpa";
import { Array as Arr, Effect, Schema, pipe } from "effect";

import { launched, placeFor, unreadable } from "#/fallow-launch.ts";
import type { Launch } from "#/fallow-launch.ts";
import { EVERY_FILE } from "#/read-report/index.ts";

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @hime5 vpa-fallow.fallow-files.file-list */
const FileList = Schema.Struct({ files: Schema.Array(Schema.String) });

/** @hime5 vpa-fallow.fallow-files.workspace */
const Workspace = Schema.Struct({ path: Schema.String });

/** @hime5 vpa-fallow.fallow-files.workspace-list */
const WorkspaceList = Schema.Struct({ workspaces: Schema.Array(Workspace) });

/** @hime5 vpa-fallow.fallow-files.listing-files */
const LISTING_FILES = ["project", "info", "--files", EVERY_FILE];

/** @hime5 vpa-fallow.fallow-files.listing-workspaces */
const LISTING_WORKSPACES = ["project", "workspaces"];

const listed = <List>(
  place: Effect.Success<ReturnType<typeof placeFor>>,
  args: readonly string[],
  schema: Schema.ConstraintDecoder<List>,
): Effect.Effect<List, ToolError, ToolServices> =>
  Effect.gen(function* list() {
    const shape = ["--quiet", "--format", "json", "--config", place.configFile];
    const { code, printed } = yield* launched(place, [...args, ...shape]);
    return yield* Schema.decodeEffect(Schema.fromJsonString(schema))(printed).pipe(
      Effect.mapError(() => unreadable({ args, code, said: printed })),
    );
  });

/** @internal */
export const analyzedFiles = (
  launch: Launch,
): Effect.Effect<readonly string[], ToolError, ToolServices> =>
  Effect.gen(function* analyzed() {
    const place = yield* placeFor(launch);
    const [{ files }, { workspaces }] = yield* Effect.all(
      [listed(place, LISTING_FILES, FileList), listed(place, LISTING_WORKSPACES, WorkspaceList)],
      { concurrency: "unbounded" },
    );
    const manifests = pipe(
      workspaces,
      Arr.map(({ path }) => `${path}/${PACKAGE_JSON_FILE}`),
    );
    return [...files, PNPM_WORKSPACE_FILE, PACKAGE_JSON_FILE, ...manifests];
  }).pipe(Effect.scoped);
