import { Array as Arr, Effect, Option, Schema, pipe } from "effect";

import { EVERY_FILE } from "#/every-file.ts";
import { placeFor } from "#/fallow-launch.ts";
import type { Launch } from "#/fallow-launch.ts";
import type { Finding, ToolError, ToolServices } from "#/tool-types.ts";

import { listed } from "./fallow-listing.ts";

/** @hime5 vpa-fallow.fallow-suppressions.suppression */
const Suppression = Schema.Struct({ line: Schema.Finite, kind: Schema.NullOr(Schema.String) });

/** @hime5 vpa-fallow.fallow-suppressions.suppressed-file */
const SuppressedFile = Schema.Struct({
  path: Schema.String,
  suppressions: Schema.Array(Suppression),
});

/** @hime5 vpa-fallow.fallow-suppressions.inventory */
const Inventory = Schema.Struct({ files: Schema.Array(SuppressedFile) });

/** @hime5 vpa-fallow.fallow-suppressions.listing */
const LISTING = ["project", "suppressions", EVERY_FILE];

const findingsIn = ({ path: file, suppressions }: typeof SuppressedFile.Type): readonly Finding[] =>
  pipe(
    suppressions,
    Arr.map(({ line, kind }) => {
      const hidden = pipe(
        Option.fromNullOr(kind),
        Option.match({ onNone: () => "results", onSome: (name) => `results of ${name}` }),
      );
      return {
        rule: "suppression-comment",
        file,
        line,
        message: `A fallow-ignore comment hides ${hidden}. Remove the comment and fix what fallow reports.`,
      };
    }),
  );

/** @internal */
export const suppressionFindings = (
  launch: Launch,
): Effect.Effect<readonly Finding[], ToolError, ToolServices> =>
  placeFor(launch).pipe(
    Effect.flatMap((place) => listed(place, LISTING, Inventory)),
    Effect.map(({ files }) => pipe(files, Arr.flatMap(findingsIn))),
    Effect.scoped,
  );
