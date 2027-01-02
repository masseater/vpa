import { differs, oracleProperty, pass } from "@tanstack/oracles";
import { Array as Arr, Option, Record as Rec, Result, pipe } from "effect";
import { constantFrom, record, shuffledSubarray } from "fast-check";

import { pickAsset } from "./pick-asset.ts";

/** @hime5 vpa-dependencies.test.pick-asset.runs */
const RUNS = 300;

/** @hime5 vpa-dependencies.test.pick-asset.seed */
const SEED = 1;

/** @hime5 vpa-dependencies.test.pick-asset.most-builds */
const MOST_BUILDS = 6;

/** @hime5 vpa-dependencies.test.pick-asset.authority */
const AUTHORITY =
  "libs/vpa-dependencies/skills/install-cli-tools/SKILL.md, section A GitHub release";

/** @hime5 vpa-dependencies.test.pick-asset.no-asset */
const NO_ASSET = "none";

/** @hime5 vpa-dependencies.test.pick-asset.error */
const ERROR = "an error";

/** @hime5 vpa-dependencies.test.pick-asset.tools */
const TOOLS = ["demo", "win-tool", "mac-cli", "linux64-arm64"];

/** @hime5 vpa-dependencies.test.pick-asset.builds */
const BUILDS = {
  "linux-x64": [
    "linux_amd64",
    "linux-x64",
    "linux-x86-64",
    "x86_64-unknown-linux-gnu",
    "x86_64-unknown-linux-musl",
    "x86_64_v3-unknown-linux-gnu",
    "linux_amd64v1",
    "linux-intel64",
    "linux-em64t",
    "Linux-64bit",
    "linux64",
    "linux-64",
    "linux",
    "manylinux_2_28_x86_64",
    "manylinux2014_x86_64",
    "musllinux_1_2_x86_64",
    "ubuntu22.04-x64",
    "debian12-x64",
    "fedora41-x64",
    "centos7-x64",
    "rhel9-x64",
    "alpine3-x64",
  ],
  "linux-arm64": [
    "linux_arm64",
    "linux-aarch64",
    "Linux-ARM64",
    "linux_arm64v8",
    "linux-armv8",
    "linux-arm64e",
    "linux-aarch64-bit",
    "aarch64-unknown-linux-gnu",
  ],
  "darwin-x64": [
    "darwin_amd64",
    "macOS_x86_64",
    "macos-intel",
    "osx-x64",
    "mac-x64",
    "macosx-x64",
    "macos14-x64",
    "macos64",
    "macos-64",
    "mac64",
    "osx64",
    "x86_64-apple-darwin",
  ],
  "darwin-arm64": [
    "darwin_arm64",
    "macOS-aarch64",
    "macos-apple-silicon",
    "apple-silicon",
    "aarch64-apple-darwin",
  ],
  "win32-x64": [
    "windows_amd64",
    "win-x64",
    "win64",
    "Windows64",
    "windows-64",
    "Windows-64bit",
    "win32-x64",
    "mingw-x64",
    "mingw64",
    "mingw32-x86_64",
    "x86_64-pc-windows-msvc",
    "x86_64-pc-windows-gnu",
  ],
  "win32-arm64": ["windows_arm64", "aarch64-pc-windows-msvc"],
  foreign: [
    "linux_386",
    "linux-x86",
    "linux-i686",
    "linux-ia32",
    "linux-ia64",
    "linux-x32",
    "linux_arm",
    "linux-arm32",
    "linux_armv7",
    "linux-armv7l",
    "linux-armel",
    "linux-armv6hf",
    "arm-unknown-linux-gnueabihf",
    "linux-riscv64",
    "linux-loong64",
    "linux-ppc64le",
    "powerpc64le-unknown-linux-gnu",
    "thumbv7neon-unknown-linux-gnueabihf",
    "linux-s390x",
    "linux-mips64",
    "linux-sparc64",
    "Linux-32bit",
    "linux32",
    "linux-32",
    "macos-32",
    "mac-32",
    "osx-32",
    "win-32",
    "Windows32",
    "windows-32",
    "aarch64-linux-android",
    "freebsd_amd64",
    "netbsd_amd64",
    "openbsd_amd64",
    "dragonfly_amd64",
    "illumos_amd64",
    "solaris_amd64",
    "aix_ppc64",
    "ios-arm64-apple",
    "darwin-ppc64",
    "windows_386",
    "wasm32-wasip1",
  ],
} as const;

/** @hime5 vpa-dependencies.test.pick-asset.platforms */
const PLATFORMS: readonly string[] = [...Rec.keys(Rec.remove(BUILDS, "foreign")), "sunos-x64"];

/** @hime5 vpa-dependencies.test.pick-asset.build */
interface Build {
  readonly platform: string;
  readonly words: string;
}

/** @hime5 vpa-dependencies.test.pick-asset.every-build */
const EVERY_BUILD: readonly Build[] = pipe(
  Rec.toEntries(BUILDS),
  Arr.flatMap(([platform, spelled]) =>
    pipe(
      spelled,
      Arr.map((words) => ({ platform, words })),
    ),
  ),
);

/** @hime5 vpa-dependencies.test.pick-asset.ranked */
const RANKED: Readonly<Record<string, readonly string[]>> = {
  "linux-x64": [
    "demo-1.2.3-x86_64-unknown-linux-gnu.tar.gz",
    "demo-1.2.3-x86_64-unknown-linux-gnu.tar.xz",
    "demo-1.2.3-x86_64-unknown-linux-gnu.tar.zst",
    "demo-1.2.3-linux-x64.tar.gz",
    "demo_1.2.3_linux_x64.tar.gz",
    "demo-contrib-1.2.3-linux-x64.tar.gz",
    "demo-1.2.3-x86_64-unknown-linux-musl.tar.gz",
    "demo-1.2.3-x86_64-unknown-linux-gnu-debug.tar.gz",
    "demo-1.2.3-linux-x64-test.tar.gz",
    "demo-1.2.3-linux.tar.gz",
    "toolbox-1.2.3-x86_64-unknown-linux-gnu.tar.gz",
    "helper-x86_64-unknown-linux-gnu.tar.gz",
    "demonstration-x86_64-unknown-linux-gnu.tar.gz",
  ],
  "darwin-arm64": [
    "Demo-1.2.3-aarch64-apple-darwin.tgz",
    "Demo-1.2.3-aarch64-apple-darwin.tar.bz2",
    "Demo-1.2.3-aarch64-apple-darwin.tzst",
    "Demo-1.2.3-aarch64-apple-darwin.zip",
    "demo-1.2.3-darwin-universal.tar.gz",
    "toolbox-1.2.3-aarch64-apple-darwin.tar.gz",
  ],
  "win32-x64": [
    "demo-1.2.3-x86_64-pc-windows-msvc.zip",
    "demo-1.2.3-x86_64-pc-windows-msvc.tar.gz",
    "demo-1.2.3-x86_64-pc-windows-msvc.txz",
    "demo-1.2.3-windows-x64.ZIP",
    "demo-1.2.3-x86_64-pc-windows-gnu.zip",
    "demo-1.2.3-win32.zip",
    "toolbox-1.2.3-x86_64-pc-windows-msvc.zip",
  ],
};

/** @hime5 vpa-dependencies.test.pick-asset.never */
const NEVER = [
  "checksums.txt",
  "demo-1.2.3.tar.gz",
  "demo-1.2.3-linux-x64",
  "demo-1.2.3-linux-x64.zip",
  "demo-1.2.3-linux-x64.deb",
  "demo-1.2.3-linux-x64.tar.gz.sha256",
  "demo-1.2.3-aarch64-apple-darwin.pkg",
  "demo-1.2.3-x86_64-pc-windows-msvc.msi",
];

const orNone = Option.getOrElse(() => NO_ASSET);

const pickedBy = (pick: () => ReturnType<typeof pickAsset>): string =>
  Result.try(() => orNone(pick())).pipe(Result.getOrElse(() => ERROR));

oracleProperty({
  id: "vpa-dependencies.pick-asset.fits-the-platform",
  owns: ["src/install-tools/pick-asset.ts#pickAsset"],
  law: {
    statement:
      "pickAsset picks an archive that is built for the asked operating system and architecture, however its name spells them and in whatever order GitHub lists the assets, and picks nothing when the release holds no such archive. The words of the tool's own name say nothing about the platform.",
    authority: AUTHORITY,
    limits: "Evaluated on the spellings of the table, one program per release.",
  },
  histories: {
    arbitrary: record({
      platform: constantFrom(...PLATFORMS),
      tool: constantFrom(...TOOLS),
      builds: shuffledSubarray([...EVERY_BUILD], { maxLength: MOST_BUILDS }),
    }),
    runs: RUNS,
    fixedSeeds: [SEED],
  },
  model: ({ platform, builds }) =>
    pipe(
      builds,
      Arr.map((build) => build.platform),
      Arr.findFirst((built) => built === platform),
      orNone,
    ),
  driver: ({ platform, tool, builds }, observe) => {
    const platformOf = pipe(
      builds,
      Arr.map((build): readonly [string, string] => [
        `${tool}-1.2.3-${build.words}.tar.gz`,
        build.platform,
      ]),
      Rec.fromEntries,
    );
    const picked = pickedBy(() => pickAsset(platform, [tool], Rec.keys(platformOf)));
    observe(
      "built for",
      Option.getOrElse(Rec.get(platformOf, picked), () => picked),
    );
  },
  check: (_plan, observations, expected) =>
    differs("built for", "the pick is built for the platform", observations, [
      { checkpoint: "built for", value: expected },
    ]) ?? pass,
});

oracleProperty({
  id: "vpa-dependencies.pick-asset.preference",
  owns: ["src/install-tools/pick-asset.ts#pickAsset"],
  law: {
    statement:
      "Among the archives that fit, pickAsset prefers the program named by bin over the repository's name and over other programs, a name that says the architecture, a build that is not for debugging, the C library of the platform, the format that needs no further program, and the shorter name, in this order. It never picks a file that is not an archive tar unpacks there.",
    authority: AUTHORITY,
    limits: "Evaluated on every subset of one ranked list of names for each of three platforms.",
  },
  histories: {
    arbitrary: constantFrom(...Rec.toEntries(RANKED)).chain(([platform, ranked]) =>
      record({
        platform: constantFrom(platform),
        ranked: constantFrom(ranked),
        assets: shuffledSubarray([...ranked, ...NEVER]),
      }),
    ),
    runs: RUNS,
    fixedSeeds: [SEED],
  },
  model: ({ ranked, assets }) =>
    pipe(
      ranked,
      Arr.findFirst((asset) => Arr.contains(assets, asset)),
      orNone,
    ),
  driver: ({ platform, assets }, observe) => {
    observe(
      "picked",
      pickedBy(() => pickAsset(platform, ["demo", "toolbox"], assets)),
    );
  },
  check: (_plan, observations, expected) =>
    differs("picked", "the best archive is picked", observations, [
      { checkpoint: "picked", value: expected },
    ]) ?? pass,
});
