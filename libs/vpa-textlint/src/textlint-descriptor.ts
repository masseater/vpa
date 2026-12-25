import { reasonOf } from "@r_masseater/quinvaro";
import { attempt, checksFailed, toolFailed } from "@r_masseater/vpa";
import { loadPackagesFromRawConfig } from "@textlint/config-loader";
import type { TextlintConfigDescriptor } from "@textlint/config-loader";
import { TextlintKernelDescriptor } from "@textlint/kernel";
import type { TextlintKernelFilterRule } from "@textlint/kernel";
import { Array as Arr, Effect, Path, pipe } from "effect";

import type { Settings } from "./settings.ts";
import { filterRulesOf, misfitsIn, rawConfigOf, rulesOf } from "./textlint-presets.ts";
import { readsDirectives } from "./unused-directives.ts";

type VpaError = ReturnType<typeof checksFailed>;

const loadedFrom = (
  root: string,
  settings: Settings,
): Effect.Effect<TextlintConfigDescriptor, VpaError, Path.Path> =>
  Effect.gen(function* load() {
    const path = yield* Path.Path;
    yield* attempt("textlint")(() => import("vite-plus/register"));
    const loaded = yield* attempt("textlint")(() =>
      loadPackagesFromRawConfig({
        rawConfig: rawConfigOf(settings),
        node_moduleDir: path.join(root, "node_modules"),
      }),
    );
    if (loaded.ok) {
      return loaded.config;
    }
    const { message, errors } = loaded.error;
    const reasons = pipe(errors, Arr.map(reasonOf), Arr.prepend(message), Arr.join("\n"));
    return yield* toolFailed("textlint")(reasons);
  });

const refuseMisfits = (misfits: readonly string[]): Effect.Effect<void, VpaError> =>
  Arr.match(misfits, {
    onEmpty: () => Effect.void,
    onNonEmpty: (found) =>
      Effect.fail(
        checksFailed(
          "vite.config.ts の textlint に、プリセットに無いルールか、true・false・オプションのどれでもない値がある",
          found,
        ),
      ),
  });

const refuseUnread = (
  { reportUnusedDirectives }: Settings,
  filters: readonly TextlintKernelFilterRule[],
): Effect.Effect<void, VpaError> => {
  if (reportUnusedDirectives !== true || pipe(filters, Arr.some(readsDirectives))) {
    return Effect.void;
  }
  return Effect.fail(
    checksFailed(
      "vite.config.ts の textlint の reportUnusedDirectives は、filters の comments が有効でないと何も調べない",
    ),
  );
};

/** @internal */
export const descriptorOf = (
  root: string,
  settings: Settings,
): Effect.Effect<TextlintKernelDescriptor, VpaError, Path.Path> =>
  Effect.gen(function* descriptor() {
    const { rules, filterRules } = yield* loadedFrom(root, settings);
    yield* refuseMisfits(misfitsIn(settings, rules));
    const filters = filterRulesOf(settings, filterRules);
    yield* refuseUnread(settings, filters);
    return new TextlintKernelDescriptor({
      rules: [...rulesOf(settings, rules)],
      filterRules: [...filters],
      plugins: [],
      configBaseDir: root,
    });
  });
