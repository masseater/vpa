import { loadPackagesFromRawConfig } from "@textlint/config-loader";
import { TextlintKernelDescriptor } from "@textlint/kernel";
import type { TextlintKernelFilterRule } from "@textlint/kernel";
import { Effect, Path } from "effect";
import { loadBuiltinPlugins } from "textlint/lib/src/loader/TextlintrcLoader.js";

import { attempt } from "#/attempt.ts";
import type { TextlintConfig } from "#/config/index.ts";
import { toolFailed } from "#/errors.ts";
import type { VpToolsError } from "#/errors.ts";

import { filterRulesOf, pluginsOf, presetRulesOf, rawConfigOf } from "./textlint-presets.ts";

/**
 * What a textlint kernel descriptor is built from: the repository root, the textlint settings and a
 * wrapper applied to each filter rule.
 */
export interface DescriptorInput {
  readonly root: string;
  readonly config: TextlintConfig;
  readonly wrap: (rule: TextlintKernelFilterRule["rule"]) => TextlintKernelFilterRule["rule"];
}

/**
 * Loads the configured textlint rules, filters and plugins from node_modules, adds the built-in
 * plugins and assembles them into one kernel descriptor.
 * @internal
 */
export const descriptorOf = ({
  root,
  config,
  wrap,
}: DescriptorInput): Effect.Effect<TextlintKernelDescriptor, VpToolsError, Path.Path> =>
  Effect.gen(function* descriptor() {
    const path = yield* Path.Path;
    const loaded = yield* attempt("textlint")(() =>
      loadPackagesFromRawConfig({
        rawConfig: rawConfigOf(config),
        node_moduleDir: path.join(root, "node_modules"),
      }),
    );
    if (!loaded.ok) {
      return yield* toolFailed("textlint")(loaded.error.message);
    }
    const { rules, filterRules, plugins } = loaded.config;
    const builtIn = yield* attempt("textlint")(loadBuiltinPlugins);
    return new TextlintKernelDescriptor({
      rules: [...rules, ...presetRulesOf(config)],
      filterRules: [...filterRules, ...filterRulesOf({ config, wrap })],
      plugins: [...pluginsOf(config), ...builtIn.plugin.toKernelPluginsFormat(), ...plugins],
      configBaseDir: root,
    });
  });
