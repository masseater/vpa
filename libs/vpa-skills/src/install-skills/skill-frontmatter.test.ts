import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, Option, Result, pipe } from "effect";
import { constantFrom } from "fast-check";

import { skillFolderOf } from "./skill-frontmatter.ts";

/** @hime5 vpa-skills.test.skill-frontmatter.runs */
const RUNS = 100;

/** @hime5 vpa-skills.test.skill-frontmatter.seed */
const SEED = 1;

/** @hime5 vpa-skills.test.skill-frontmatter.mode */
const MODE = 0o644;

/** @hime5 vpa-skills.test.skill-frontmatter.unnamed-skill */
const UNNAMED_SKILL = "none";

/** @hime5 vpa-skills.test.skill-frontmatter.named */
const NAMED = [
  "---\nname: beta\n---\n\n# Beta\n",
  "---\nname: beta\n---",
  "---\r\nname: beta\r\n---\r\n",
  "---  \ndescription: name\nname: 'beta' # quoted\nmetadata:\n  name: other\n---\n",
  '---\nname: "beta"\n---\n\n---\nname: other\n---\n',
  "---\ndescription: |\n  name: other\nname: beta\n---\n",
];

/** @hime5 vpa-skills.test.skill-frontmatter.unnamed */
const UNNAMED = [
  "",
  "# beta\n",
  "name: beta\n",
  "\n---\nname: beta\n---\n",
  "---\nname: beta\n",
  "```yaml\nname: beta\n```\n",
  "+++\nname: beta\n+++\n",
  "---\nName: beta\n---\n",
  "---\nname: [beta]\n---\n",
  "---\nname: 12\n---\n",
  "---\nname: beta: x\n---\n",
  "---\nbeta\n---\n",
];

const folderIn = (markdown: string): unknown =>
  Result.try(() => {
    const bytes = new TextEncoder().encode(markdown);
    const { directory, name } = skillFolderOf({ path: "skills/a/SKILL.md", bytes, mode: MODE });
    return { directory, name: Option.getOrElse(name, () => UNNAMED_SKILL) };
  }).pipe(Result.getOrElse(String));

oracleProperty({
  id: "vpa-skills.skill-frontmatter.name",
  owns: ["src/install-skills/skill-frontmatter.ts#skillFolderOf"],
  law: {
    statement:
      "A skill lies in the folder of its SKILL.md and has the name that is written as a text in the YAML frontmatter with which the file starts. Any other file gives no name.",
    authority: "libs/vpa-skills/skills/install-agent-skills/SKILL.md, section A GitHub source",
    limits: "Evaluated on the files of the two lists.",
  },
  histories: {
    arbitrary: constantFrom(...NAMED, ...UNNAMED),
    runs: RUNS,
    fixedSeeds: [SEED],
  },
  model: (markdown): unknown => {
    if (pipe(NAMED, Arr.contains(markdown))) {
      return { directory: "skills/a", name: "beta" };
    }
    return { directory: "skills/a", name: UNNAMED_SKILL };
  },
  driver: (markdown, observe) => {
    observe("folder", folderIn(markdown));
  },
  check: (_markdown, observations, expected) =>
    differs("folder", "the folder and the name are read", observations, [
      { checkpoint: "folder", value: expected },
    ]) ?? pass,
});
