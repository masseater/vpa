import { TextlintPluginDescriptor } from "@textlint/kernel";
import type {
  TextlintKernelFilterRule,
  TextlintKernelPlugin,
  TextlintMessage,
} from "@textlint/kernel";

type Processing = ReturnType<TextlintPluginDescriptor["processor"]["processor"]>;

/**
 * @hime5 vpa-textlint.watched-plugin.watching
 * @internal
 */
export interface Watching {
  readonly plugin: TextlintKernelPlugin;
  readonly filterRule: TextlintKernelFilterRule;
  readonly sources: readonly string[];
  readonly raised: readonly (readonly TextlintMessage[])[];
}

/** @internal */
export const watching = (given: TextlintPluginDescriptor, extension: string): Watching => {
  const sources: string[] = [];
  const raised: (readonly TextlintMessage[])[] = [];

  class Watched {
    private readonly inner = new TextlintPluginDescriptor(given.toKernel()).processor;

    private readonly extensions = [extension];

    public availableExtensions(): string[] {
      return [...this.extensions];
    }

    public processor(): Processing {
      const processing = this.inner.processor(extension);
      return {
        preProcess: (text, file) => processing.preProcess(text, file),
        postProcess: (messages, file): ReturnType<Processing["postProcess"]> => {
          raised.push([...messages]);
          return processing.postProcess(messages, file);
        },
      };
    }
  }

  return {
    plugin: { pluginId: given.id, plugin: { Processor: Watched } },
    filterRule: {
      ruleId: "source",
      rule: (context): Readonly<Record<string, never>> => {
        sources.push(context.getSource());
        return {};
      },
      options: true,
    },
    sources,
    raised,
  };
};
