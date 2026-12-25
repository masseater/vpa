import { parent } from "@r_masseater/quinvaro";
import { Option, Predicate, Schema, pipe } from "effect";
import { fromMarkdown } from "mdast-util-from-markdown";
import { frontmatterFromMarkdown } from "mdast-util-frontmatter";
import { frontmatter } from "micromark-extension-frontmatter";
import { parse } from "yaml";

import type { SkillFolder } from "./select.ts";
import type { KeptFile } from "./skill-files.ts";

/** @hime5 vpa-skills.skill-frontmatter.kind */
const FRONTMATTER_KIND = "yaml";

/** @hime5 vpa-skills.skill-frontmatter.schema */
const SkillFrontmatter = Schema.Struct({ name: Schema.String });

const decodeFrontmatter = Schema.decodeUnknownOption(SkillFrontmatter);

const parseYaml = Option.liftThrowable((yaml: string): unknown => parse(yaml));

const frontmatterYamlOf = (markdown: string): Option.Option<string> => {
  const [first] = fromMarkdown(markdown, {
    extensions: [frontmatter([FRONTMATTER_KIND])],
    mdastExtensions: [frontmatterFromMarkdown([FRONTMATTER_KIND])],
  }).children;
  if (Predicate.isUndefined(first) || first.type !== FRONTMATTER_KIND) {
    return Option.none();
  }
  return Option.some(first.value);
};

const skillNameOf = (markdown: string): Option.Option<string> =>
  pipe(
    frontmatterYamlOf(markdown),
    Option.flatMap(parseYaml),
    Option.flatMap(decodeFrontmatter),
    Option.map(({ name }) => name),
  );

/** @internal */
export const skillFolderOf = ({ path, bytes }: KeptFile): SkillFolder => ({
  directory: parent(path),
  name: skillNameOf(new TextDecoder().decode(bytes)),
});
