import { attempt } from "@r_masseater/vpa";
import type { installAll } from "@r_masseater/vpa";
import { TextlintKernel } from "@textlint/kernel";
import type { TextlintKernelDescriptor, TextlintMessage } from "@textlint/kernel";
import markdown from "@textlint/textlint-plugin-markdown";
import { Array as Arr, Effect } from "effect";

type ToolError = Effect.Error<typeof installAll>;

type Processing = ReturnType<InstanceType<typeof markdown.Processor>["processor"]>;

export type KernelOptions = ReturnType<TextlintKernelDescriptor["toKernelOptions"]>;

/** @hime5 vpa-textlint.lint-markdown.document */
interface Document {
  readonly filePath: string;
  readonly text: string;
}

/** @hime5 vpa-textlint.lint-markdown.linted */
interface Linted {
  readonly shown: readonly TextlintMessage[];
  readonly raised: readonly TextlintMessage[];
}

const watchedBy = (
  watch: (messages: readonly TextlintMessage[]) => void,
): typeof markdown.Processor =>
  class extends markdown.Processor {
    public override processor(extension: string): Processing {
      const { preProcess, postProcess } = super.processor(extension);
      return {
        preProcess,
        postProcess: (messages, filePath): ReturnType<Processing["postProcess"]> => {
          watch([...messages]);
          return postProcess(messages, filePath);
        },
      };
    }
  };

/** @internal */
export const lintMarkdown = (
  options: KernelOptions,
  { filePath, text }: Document,
): Effect.Effect<Linted, ToolError> =>
  Effect.suspend(() => {
    const raised: (readonly TextlintMessage[])[] = [];
    const Processor = watchedBy((messages) => {
      raised.push(messages);
    });
    const plugin = { pluginId: "@textlint/textlint-plugin-markdown", plugin: { Processor } };
    const linting = { ...options, ext: ".md", filePath, plugins: [plugin] };
    return attempt("textlint")(() => new TextlintKernel().lintText(text, linting)).pipe(
      Effect.map(({ messages }) => ({ shown: messages, raised: Arr.flatten(raised) })),
    );
  });
