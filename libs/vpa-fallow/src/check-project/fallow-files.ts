import { PACKAGE_JSON_FILE, PNPM_WORKSPACE_FILE } from "@r_masseater/glossary";
import { Array as Arr, Effect, Schema, pipe } from "effect";

import { EVERY_FILE } from "#/every-file.ts";
import { placeFor } from "#/fallow-launch.ts";
import type { Launch } from "#/fallow-launch.ts";
import type { ToolError, ToolServices } from "#/tool-types.ts";

import { listed } from "./fallow-listing.ts";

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
