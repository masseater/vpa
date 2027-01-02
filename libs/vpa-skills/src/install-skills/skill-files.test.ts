import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, Record as Rec, Result, String as Str, pipe } from "effect";
import { Tar } from "effect/encoding";
import { constantFrom, record, shuffledSubarray } from "fast-check";

import { skillFilesIn } from "./skill-files.ts";
import type { KeptFile, TarEntry } from "./skill-files.ts";

/** @hime5 vpa-skills.test.skill-files.runs */
const RUNS = 200;

/** @hime5 vpa-skills.test.skill-files.seed */
const SEED = 1;

/** @hime5 vpa-skills.test.skill-files.archive */
interface Archive {
  readonly files: readonly string[];
  readonly links: Readonly<Record<string, string>>;
  readonly skills: readonly string[];
  readonly copies: Readonly<Record<string, string>>;
}

/** @hime5 vpa-skills.test.skill-files.link-step */
const LINK_STEP = 1;

/** @hime5 vpa-skills.test.skill-files.chain-start */
const CHAIN_START = 1;

/** @hime5 vpa-skills.test.skill-files.chain-length */
const CHAIN_LENGTH = 40;

const chainLink = (step: number): readonly [string, string] => [
  `chain/${String(step)}`,
  String(step + LINK_STEP),
];

/** @hime5 vpa-skills.test.skill-files.chain */
const CHAIN: Readonly<Record<string, string>> = pipe(
  Arr.range(CHAIN_START, CHAIN_LENGTH),
  Arr.map(chainLink),
  Rec.fromEntries,
);

/** @hime5 vpa-skills.test.skill-files.chain-end */
const CHAIN_END = `chain/${String(CHAIN_LENGTH + LINK_STEP)}`;

/** @hime5 vpa-skills.test.skill-files.archives */
const ARCHIVES: readonly Archive[] = [
  {
    files: ["README.md", "skills/a/SKILL.md", "skills/a/in/b/SKILL.md", "skills/ab/x", "run.sh"],
    links: { "docs/skill": "../skills/a" },
    skills: ["skills/a/SKILL.md", "skills/a/in/b/SKILL.md"],
    copies: {},
  },
  {
    files: ["SKILL.md", "docs/x.md"],
    links: { "notes.md": "docs//./x.md" },
    skills: ["SKILL.md"],
    copies: { "docs/x.md": "docs/x.md", "notes.md": "docs/x.md" },
  },
  {
    files: ["shared/x.md", "shared/in/y.md", "skills/a/SKILL.md", "skills/z.md"],
    links: {
      "skills/a/x.md": "../../shared/x.md",
      "skills/a/shared": "../../shared",
      "skills/a/through.md": "shared/in/../x.md",
      "skills/a/above.md": "shared/../skills/z.md",
      "skills/a/in": "shared/in",
    },
    skills: ["skills/a/SKILL.md"],
    copies: {
      "skills/a/x.md": "shared/x.md",
      "skills/a/shared/x.md": "shared/x.md",
      "skills/a/shared/in/y.md": "shared/in/y.md",
      "skills/a/through.md": "shared/x.md",
      "skills/a/above.md": "skills/z.md",
      "skills/a/in/y.md": "shared/in/y.md",
    },
  },
  {
    files: ["README.md", "etc/hosts", "skills/a/SKILL.md", "skills/a/etc/hosts"],
    links: {
      "skills/a/out.md": "../../../README.md",
      "skills/a/absolute": "/etc/hosts",
      "skills/a/gone": "nothing",
      "skills/a/self": "self",
      "skills/a/around": "around/../SKILL.md",
    },
    skills: ["skills/a/SKILL.md"],
    copies: { "skills/a/etc/hosts": "skills/a/etc/hosts" },
  },
  {
    files: ["skills/a/SKILL.md", "skills/b/x"],
    links: { "skills/a/up": ".." },
    skills: ["skills/a/SKILL.md"],
    copies: {
      "skills/a/up/a/SKILL.md": "skills/a/SKILL.md",
      "skills/a/up/b/x": "skills/b/x",
    },
  },
  {
    files: ["shared/skill.md", "skills/a/x", "skills/b/y"],
    links: { "skills/a/SKILL.md": "../../shared/skill.md", "skills/b/SKILL.md": "../nothing" },
    skills: ["skills/a/SKILL.md"],
    copies: { "skills/a/SKILL.md": "shared/skill.md", "skills/a/x": "skills/a/x" },
  },
  {
    files: ["skills/a/SKILL.md", CHAIN_END],
    links: { ...CHAIN, "skills/a/x": "../../chain/2", "skills/a/y": "../../chain/1" },
    skills: ["skills/a/SKILL.md"],
    copies: { "skills/a/x": CHAIN_END },
  },
];

const entriesOf = ({ files, links }: Archive): readonly TarEntry[] => [
  ...pipe(
    files,
    Arr.map((path) => ({
      header: Tar.file(path, path, { mode: path.length }).header,
      bytes: new TextEncoder().encode(path),
    })),
  ),
  ...pipe(
    Rec.toEntries(links),
    Arr.map(([path, target]) => ({
      header: Tar.symlink(path, target).header,
      bytes: new Uint8Array(),
    })),
  ),
];

const textOf = ({ path, bytes, mode }: KeptFile): string =>
  `${path} holds ${new TextDecoder().decode(bytes)} with ${String(mode)}`;

const sortedTexts = (files: readonly KeptFile[]): readonly string[] =>
  pipe(files, Arr.map(textOf), Arr.sortBy(Str.Order));

const seenIn = (entries: readonly TarEntry[]): unknown =>
  Result.try(() => {
    const { skillFiles, files } = skillFilesIn(entries);
    return { skillFiles: sortedTexts(skillFiles), files: sortedTexts(files) };
  }).pipe(Result.getOrElse(String));

const expectedOf = ({ skills, copies }: Archive): unknown => {
  const sourceOf = (path: string): string => copies[path] ?? path;
  const kept = pipe(
    [...skills, ...Rec.keys(copies)],
    Arr.dedupe,
    Arr.map((path) => ({
      path,
      bytes: new TextEncoder().encode(sourceOf(path)),
      mode: sourceOf(path).length,
    })),
  );
  return {
    skillFiles: pipe(
      kept,
      Arr.filter(({ path }) => Arr.contains(skills, path)),
      sortedTexts,
    ),
    files: sortedTexts(kept),
  };
};

oracleProperty({
  id: "vpa-skills.skill-files.what-a-checkout-shows",
  owns: ["src/install-skills/skill-files.ts#skillFilesIn"],
  law: {
    statement:
      "skillFilesIn keeps the files of every folder with a SKILL.md, whatever the order of the entries. In place of a link it keeps the file that the link leads to in a checkout, or the files of that folder, following links on the way as the operating system does. A link that leads outside of the archive, to nothing or around in a circle gives nothing.",
    authority: "libs/vpa-skills/skills/install-agent-skills/SKILL.md, section A GitHub source",
    limits: "Evaluated on seven archives in random order.",
  },
  histories: {
    arbitrary: constantFrom(...ARCHIVES).chain((archive) => {
      const entries = entriesOf(archive);
      return record({
        archive: constantFrom(archive),
        entries: shuffledSubarray([...entries], { minLength: entries.length }),
      });
    }),
    runs: RUNS,
    fixedSeeds: [SEED],
  },
  model: ({ archive }) => expectedOf(archive),
  driver: ({ entries }, observe) => {
    observe("seen", seenIn(entries));
  },
  check: (_plan, observations, expected) =>
    differs("seen", "the files are those of a checkout", observations, [
      { checkpoint: "seen", value: expected },
    ]) ?? pass,
});
