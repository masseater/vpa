import { checksFailed } from "@r_masseater/vpa";
import type { ToolError, ToolServices } from "@r_masseater/vpa";
import { Array as Arr, Effect, Option, Predicate, Record as Rec, pipe } from "effect";

import { ruleOf, writtenIds } from "./active.ts";
import type { Plugins } from "./active.ts";
import { loadNativePlugin } from "./addon/native.ts";
import type { NativeRule } from "./addon/native.ts";
import { fold } from "./fold.ts";
import type { Folded } from "./fold.ts";
import type { LintSettings, NativePlugin, Plugin } from "./settings.ts";

/**
 * @hime5 vpa-lintframe.prepare.prepared
 * @internal
 */
export interface Prepared<Rule, Own> {
  readonly folded: Folded<Rule, Own>;
  readonly plugins: Plugins<Rule | NativeRule>;
}

/** @hime5 vpa-lintframe.prepare.prepare-request */
interface PrepareRequest<Rule, Own> {
  readonly key: string;
  readonly scope: "file" | "repository";
  readonly settings: LintSettings<Rule, Own>;
}

/** @hime5 vpa-lintframe.prepare.indent */
const INDENT = "  ";

const isNativePlugin = (plugin: unknown): plugin is NativePlugin =>
  Predicate.hasProperty(plugin, "native");

const loaded = <Rule>(
  plugin: Plugin<Rule> | NativePlugin,
): Effect.Effect<Plugin<Rule | NativeRule>, ToolError, ToolServices> => {
  if (isNativePlugin(plugin)) {
    return loadNativePlugin(plugin.native);
  }
  return Effect.succeed(plugin);
};

const failure = (key: string, message: string, lines: readonly string[]): ToolError =>
  pipe(
    lines,
    Arr.map((line) => `${INDENT}${line}`),
    Arr.prepend(`${key}: ${message}`),
    Arr.join("\n"),
    checksFailed,
  );

const refuseOverrides = <Rule, Own>(
  request: PrepareRequest<Rule, Own>,
  folded: Folded<Rule, Own>,
): Effect.Effect<void, ToolError> => {
  const refused = failure(
    request.key,
    "リポジトリ全体を 1 回で検査するリンターに overrides は書けない",
    ["vite.config.ts の overrides を消す"],
  );
  return Effect.fail(refused).pipe(
    Effect.when(
      Effect.sync(
        () => request.scope === "repository" && Arr.isReadonlyArrayNonEmpty(folded.overrides),
      ),
    ),
    Effect.asVoid,
  );
};

const refuseUnknown = <Rule, Own>(
  key: string,
  prepared: Prepared<Rule, Own>,
): Effect.Effect<void, ToolError> =>
  pipe(
    writtenIds(prepared.folded),
    Arr.filter((id) => Option.isNone(ruleOf(prepared.plugins)(id))),
    Arr.match({
      onEmpty: () => Effect.void,
      onNonEmpty: (unknown) =>
        Effect.fail(failure(key, "rules の id が plugins のどのルールにも無い", unknown)),
    }),
  );

/** @internal */
export const preparedOf = <Rule, Own>(
  request: PrepareRequest<Rule, Own>,
): Effect.Effect<Prepared<Rule, Own>, ToolError, ToolServices> =>
  Effect.gen(function* prepare() {
    const folded = fold(request.settings);
    yield* refuseOverrides(request, folded);
    const plugins = yield* Effect.forEach(
      Rec.toEntries(folded.plugins),
      ([name, plugin]) => Effect.map(loaded(plugin), (resolved) => [name, resolved] as const),
      { concurrency: 1 },
    );
    const prepared = { folded, plugins: Rec.fromEntries(plugins) };
    yield* refuseUnknown(request.key, prepared);
    return prepared;
  });
