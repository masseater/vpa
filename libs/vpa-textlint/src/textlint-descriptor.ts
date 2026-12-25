import { reasonOf } from "@r_masseater/quinvaro";
import { checksFailed, toolFailed } from "@r_masseater/vpa";
import { attempt } from "@r_masseater/vpa/download";
import { loadPackagesFromRawConfig } from "@textlint/config-loader";
import type { TextlintConfigDescriptor } from "@textlint/config-loader";
import { TextlintKernelDescriptor } from "@textlint/kernel";
import { Array as Arr, Effect, Path, pipe } from "effect";
import { loadBuiltinPlugins } from "textlint/lib/src/loader/TextlintrcLoader.js";

import type { PassSettings } from "./settings.ts";
import { filterRulesOf, misfitsIn, pluginsOf, rawConfigOf, rulesOf } from "./textlint-presets.ts";

type VpaError = ReturnType<typeof checksFailed>;

const loadedFrom = (
  root: string,
  config: PassSettings,
): Effect.Effect<TextlintConfigDescriptor, VpaError, Path.Path> =>
  Effect.gen(function* load() {
    const path = yield* Path.Path;
    yield* attempt("textlint")(() => import("vite-plus/register"));
    const loaded = yield* attempt("textlint")(() =>
      loadPackagesFromRawConfig({
        rawConfig: rawConfigOf(config),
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
          Arr.join(
            [
              "vpa-textlint: vite.config.ts の textlint に、プリセットに無いルールか、true・false・オプションのどれでもない値がある",
              ...found,
            ],
            "\n  ",
          ),
        ),
      ),
  });

/** @internal */
export const descriptorOf = (
  root: string,
  config: PassSettings,
): Effect.Effect<TextlintKernelDescriptor, VpaError, Path.Path> =>
  Effect.gen(function* descriptor() {
    const { rules, filterRules, plugins } = yield* loadedFrom(root, config);
    yield* refuseMisfits(misfitsIn(config, rules));
    const builtIn = yield* attempt("textlint")(loadBuiltinPlugins);
    return new TextlintKernelDescriptor({
      rules: [...rulesOf(config, rules)],
      filterRules: [...filterRulesOf(config, filterRules)],
      plugins: [...pluginsOf(config), ...builtIn.plugin.toKernelPluginsFormat(), ...plugins],
      configBaseDir: root,
    });
  });
