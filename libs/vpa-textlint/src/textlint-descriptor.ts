import { toolFailed } from "@r_masseater/vpa";
import type { checksFailed } from "@r_masseater/vpa";
import { attempt } from "@r_masseater/vpa/download";
import { loadPackagesFromRawConfig } from "@textlint/config-loader";
import { TextlintKernelDescriptor } from "@textlint/kernel";
import type { TextlintKernelFilterRule } from "@textlint/kernel";
import { Effect, Path } from "effect";
import { loadBuiltinPlugins } from "textlint/lib/src/loader/TextlintrcLoader.js";

import type { Settings } from "./settings.ts";
import { filterRulesOf, pluginsOf, presetRulesOf, rawConfigOf } from "./textlint-presets.ts";

type VpaError = ReturnType<typeof checksFailed>;

/** @hime5 vpa-textlint.textlint-descriptor.descriptor-input */
export interface DescriptorInput {
  readonly root: string;
  readonly config: Settings;
  readonly wrap: (rule: TextlintKernelFilterRule["rule"]) => TextlintKernelFilterRule["rule"];
}

/** @internal */
export const descriptorOf = ({
  root,
  config,
  wrap,
}: DescriptorInput): Effect.Effect<TextlintKernelDescriptor, VpaError, Path.Path> =>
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
