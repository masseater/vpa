import { checksFailed } from "@r_masseater/vpa";
import type { installAll, defineTool } from "@r_masseater/vpa";
import { Array as Arr, Effect } from "effect";
import type { Schema } from "effect";

import type { AllFiles } from "./all-files.ts";
import { fold } from "./fold.ts";
import type { Folded } from "./fold.ts";
import { refuseIdle } from "./idle.ts";
import { layersOf } from "./layers.ts";
import { ownFrom } from "./own.ts";
import type { Merge } from "./own.ts";
import { ruledBy } from "./ruled.ts";
import type { Ruled } from "./ruled.ts";
import type { LintSettings, RuleMeta, Scope } from "./settings.ts";

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @internal */
export interface Prepared<Rule, Own> extends Ruled<Rule> {
  readonly own: Own;
  readonly folded: Folded;
}

/** @internal */
export interface PrepareRequest<Rule, Own> {
  readonly linter: {
    readonly files: readonly string[];
    readonly scope: Scope;
    readonly settings: Schema.Codec<Own, unknown>;
    readonly merge?: Merge<Own>;
  };
  readonly settings: LintSettings<Rule, Own>;
  readonly files: AllFiles["files"];
}

const refuseOverrides = (scope: Scope, { overrides }: Folded): Effect.Effect<void, ToolError> => {
  if (scope === "repository" && Arr.isReadonlyArrayNonEmpty(overrides)) {
    return Effect.fail(
      checksFailed("リポジトリ全体を 1 回で検査するリンターに overrides は書けない", [
        "vite.config.ts の overrides を消す",
      ]),
    );
  }
  return Effect.void;
};

/** @internal */
export const preparedOf = <Rule extends RuleMeta, Own>({
  linter,
  settings,
  files,
}: PrepareRequest<Rule, Own>): Effect.Effect<Prepared<Rule, Own>, ToolError, ToolServices> =>
  Effect.gen(function* prepare() {
    const layers = layersOf(settings);
    const folded = fold(layers);
    yield* refuseOverrides(linter.scope, folded);
    const ruled = yield* ruledBy(layers);
    const own = yield* ownFrom(layers, linter);
    yield* refuseIdle({ layers, files: linter.files }, files);
    return { ...ruled, own, folded };
  });
