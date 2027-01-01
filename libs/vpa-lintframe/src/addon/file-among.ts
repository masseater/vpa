import { reasonOf } from "@r_masseater/quinvaro";
import { checksFailed } from "@r_masseater/vpa";
import { Array as Arr, Effect, Result, String as Str, pipe } from "effect";

import type { ToolError } from "#/tool-types.ts";

const firstLineOf = (text: string): string => pipe(Str.split(text, "\n"), Arr.headNonEmpty);

const foundAt =
  (resolve: (specifier: string) => string) =>
  (specifier: string): Result.Result<string, string> =>
    Result.try({
      try: () => resolve(specifier),
      catch: (cause) => `${specifier}: ${firstLineOf(reasonOf(cause))}`,
    });

/** @internal */
export const fileAmong = (
  specifiers: readonly string[],
  resolve: (specifier: string) => string,
): Effect.Effect<string, ToolError> => {
  const [files, reasons] = pipe(specifiers, Arr.map(foundAt(resolve)), Arr.separate);
  return pipe(
    Arr.head(files),
    Effect.fromOption,
    Effect.mapError(() => checksFailed("アドオンが無い。探した所", reasons)),
  );
};
