import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, Record as Rec, Result, Schema, String as Str, pipe } from "effect";
import { constant, constantFrom, oneof, record } from "fast-check";

import { SettingsSchema } from "./settings.ts";

/** @hime5 vpa-dependencies.test.settings.runs */
const RUNS = 1000;

/** @hime5 vpa-dependencies.test.settings.seed */
const SEED = 1;

/** @hime5 vpa-dependencies.test.settings.sha256-length */
const SHA256_LENGTH = 64;

const sha256Of = (digit: string): string => Str.repeat(SHA256_LENGTH)(digit);

/** @hime5 vpa-dependencies.test.settings.fitting */
const FITTING = {
  name: ["owner/demo", "dotnet", "o-w/.github"],
  version: ["1.2.3", "11.0.100", "1.2.3+k1"],
  bin: ["demo", "cargo-nextest", "7z.sh"],
  file: ["demo-{version}.tar.gz", "{version}.zip", "a_b+c.tgz"],
  platformOfFile: ["linux-x64", "darwin-arm64", "win32-x64"],
  sha256: [sha256Of("a"), sha256Of("0"), sha256Of("9")],
  platformOfSha256: ["linux-arm64", "darwin-x64", "win32-x64"],
};

/** @hime5 vpa-dependencies.test.settings.flaws */
const FLAWS = {
  name: ["", "owner/", "/demo", "./demo", "owner/demo/tool", "owner demo"],
  version: ["", "v1.2.3", "latest", "1.2/3"],
  bin: ["", ".demo", "bin/demo", "../demo"],
  file: ["", ".demo.zip", "bin/demo.zip", "../demo.zip"],
  platformOfFile: ["linux", "linux-x86", "windows-x64", "linux-x64-musl"],
  sha256: ["", "abc", `${sha256Of("a")}a`, sha256Of("A"), `sha256:${sha256Of("a")}`],
  platformOfSha256: ["linux", "linux-x86", "windows-x64", "linux-x64-musl"],
  added: [
    { url: "https://files.example.com/demo.tar.gz" },
    { bin: "demo" },
    { bin: [] },
    { base: ["https://files.example.com"] },
    { sha256: sha256Of("a") },
  ],
};

type Pieces = Readonly<Record<keyof typeof FITTING, string>>;

/** @hime5 vpa-dependencies.test.settings.flaw */
type Flaw = Readonly<Record<string, unknown>>;

/** @hime5 vpa-dependencies.test.settings.single-flaws */
const SINGLE_FLAWS: readonly Flaw[] = pipe(
  Rec.toEntries(FLAWS),
  Arr.flatMap(([piece, values]) =>
    pipe(
      Arr.fromIterable<unknown>(values),
      Arr.map((value) => ({ [piece]: value })),
    ),
  ),
);

/** @hime5 vpa-dependencies.test.settings.plan */
interface Plan {
  readonly pieces: Pieces;
  readonly flaw: Flaw;
}

const settingsOf = ({ pieces, flaw }: Plan): unknown => {
  const { name, version, bin, file, platformOfFile, sha256, platformOfSha256, added } = {
    added: {},
    ...pieces,
    ...flaw,
  };
  const assets = { [platformOfFile]: file };
  return {
    [name]: { version, bin: [bin], assets, sha256: { [platformOfSha256]: sha256 }, ...added },
  };
};

const isRead = (settings: unknown): unknown =>
  Result.try(() =>
    Result.isSuccess(
      Schema.decodeUnknownResult(SettingsSchema)(settings, { onExcessProperty: "error" }),
    ),
  ).pipe(Result.getOrElse(String));

/** @hime5 vpa-dependencies.test.settings.pieces-arb */
const piecesArb = record({
  name: constantFrom(...FITTING.name),
  version: constantFrom(...FITTING.version),
  bin: constantFrom(...FITTING.bin),
  file: constantFrom(...FITTING.file),
  platformOfFile: constantFrom(...FITTING.platformOfFile),
  sha256: constantFrom(...FITTING.sha256),
  platformOfSha256: constantFrom(...FITTING.platformOfSha256),
});

/** @hime5 vpa-dependencies.test.settings.flaw-arb */
const flawArb = oneof(constant({}), constantFrom(...SINGLE_FLAWS));

oracleProperty({
  id: "vpa-dependencies.settings.shape-of-every-piece",
  owns: ["src/settings.ts#SettingsSchema"],
  law: {
    statement:
      "The settings are read when every name, version, binary, file, platform and sha256 has its shape. A single flaw refuses them wherever they are read, also when it stands under another platform.",
    authority: "libs/vpa-dependencies/skills/install-cli-tools/SKILL.md, section Core Patterns",
    limits: "Evaluated on one tool with one file and one sha256.",
  },
  histories: {
    arbitrary: record({ pieces: piecesArb, flaw: flawArb }),
    runs: RUNS,
    fixedSeeds: [SEED],
  },
  model: ({ flaw }): unknown => Rec.isEmptyReadonlyRecord(flaw),
  driver: (plan, observe) => {
    observe("read", isRead(settingsOf(plan)));
  },
  check: (_plan, observations, expected) =>
    differs("read", "the settings are read or refused", observations, [
      { checkpoint: "read", value: expected },
    ]) ?? pass,
});
