import { checksFailed } from "@r_masseater/vpa";
import { Array as Arr, Effect, Path, Record as Rec, String as Str, pipe } from "effect";

import type { ToolError } from "#/tool-types.ts";

import type { Linted } from "./lint-call.ts";

/**
 * @hime5 vpa-lintframe.reads.reads
 * @internal
 */
export type Reads = ReadonlyMap<string, readonly string[]>;

/** @hime5 vpa-lintframe.reads.answer */
interface Answer {
  readonly root: string;
  readonly files: readonly string[];
  readonly linted: Linted;
}

const placedIn =
  (path: Path.Path, root: string) =>
  ([file, given]: readonly [string, readonly string[]]): readonly [string, readonly string[]] => {
    const places = new Set(
      pipe(
        given,
        Arr.map((place) =>
          pipe(path.relative(root, path.resolve(root, place)), Str.split(path.sep), Arr.join("/")),
        ),
      ),
    );
    places.delete(file);
    return [file, Arr.fromIterable(places)];
  };

/** @internal */
export const readsIn: (request: Answer) => Effect.Effect<Reads, ToolError, Path.Path> = Effect.fn(
  function* readsIn({
    root,
    files,
    linted: { findings, reads = {} },
  }: Answer): Effect.fn.Return<Reads, ToolError, Path.Path> {
    const linted = new Set(files);
    const unasked = pipe(
      Rec.keys(reads),
      Arr.filter((file) => !linted.has(file)),
    );
    if (Arr.isReadonlyArrayNonEmpty(unasked)) {
      return yield* checksFailed("lint が、検査を頼んでいないファイルを reads に入れた", unasked);
    }
    if (
      pipe(
        findings,
        Arr.some(({ file }) => !linted.has(file)),
      )
    ) {
      return new Map();
    }
    const path = yield* Path.Path;
    const placed = placedIn(path, root);
    return new Map(pipe(Rec.toEntries(reads), Arr.map(placed)));
  },
);
