import { startsWithAny } from "@r_masseater/quinvaro";
import { Array as Arr, Option, Predicate, Record as Rec, String as Str, pipe } from "effect";

import type { Settings } from "#/settings.ts";

import type { Lock } from "./lock.ts";
import { PLACEHOLDER, baseOf } from "./plan.ts";
import type { Tool } from "./plan.ts";

/** @hime5 vpa-dependencies.replaced-pins.any-asset */
const ANY_ASSET: readonly string[] = [""];

const urlStartsOf = (tool: Tool): readonly string[] => {
  const [, { assets }] = tool;
  const files = Option.match(Option.fromNullishOr(assets), {
    onNone: () => ANY_ASSET,
    onSome: Rec.values,
  });
  return pipe(
    Option.toArray(baseOf(tool)),
    Arr.flatMap((base) =>
      pipe(
        files,
        Arr.map((file) => Str.split(PLACEHOLDER)(`${base}/${file}`)),
      ),
    ),
    Arr.map(Arr.headNonEmpty),
  );
};

const hasSha256 = ([, { sha256 }]: Tool): boolean => Option.isSome(Option.fromNullishOr(sha256));

/** @internal */
export const replacedPins = (settings: Settings, lock: Lock): Lock => {
  const tools = Rec.toEntries(settings);
  const isReplaced = pipe(tools, Arr.filter(hasSha256), Arr.flatMap(urlStartsOf), startsWithAny);
  const isNeeded = pipe(
    tools,
    Arr.filter(Predicate.not(hasSha256)),
    Arr.flatMap(urlStartsOf),
    startsWithAny,
  );
  return pipe(
    lock,
    Rec.filter((_sha256, url) => isReplaced(url) && !isNeeded(url)),
  );
};
