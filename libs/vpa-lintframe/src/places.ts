import { ancestors, withoutSuffix } from "@r_masseater/quinvaro";
import { Array as Arr, pipe } from "effect";

/** @hime5 vpa-lintframe.places.root */
const ROOT = ".";

const placesHolding = (file: string): readonly string[] =>
  pipe(ancestors(file), Arr.appendAll([ROOT, file]));

/** @internal */
export const placesOf = (files: readonly string[]): ((place: string) => boolean) => {
  const places = new Set(pipe(files, Arr.flatMap(placesHolding)));
  return (place) => places.has(withoutSuffix("/")(place));
};
