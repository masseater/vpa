import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation, Verdict } from "@tanstack/oracles";
import { Array as Arr, Option, pipe } from "effect";
import { boolean, constantFrom, integer, record, shuffledSubarray } from "fast-check";

import { pickAsset } from "./pick-asset.ts";

/** @hime5 vpa-dependencies.test.pick-asset.runs */
const RUNS = 100;

/** @hime5 vpa-dependencies.test.pick-asset.authority */
const AUTHORITY = "libs/vpa-dependencies/AGENTS.md and masseater/masseater.dev#2281";

/** @hime5 vpa-dependencies.test.pick-asset.platforms */
const PLATFORMS: readonly string[] = [
  "linux-x64",
  "linux-arm64",
  "darwin-x64",
  "darwin-arm64",
  "win32-x64",
];

/** @hime5 vpa-dependencies.test.pick-asset.tool-names */
const TOOL_NAMES: readonly string[] = ["weaver", "otelcol", "gh", "win-tool", "mac-cli"];

/** @hime5 vpa-dependencies.test.pick-asset.noise-assets */
const NOISE_ASSETS: readonly string[] = [
  "checksums.txt",
  "dist-manifest.json",
  "sha256.sum",
  "source.tar.gz",
  "source.tar.gz.sha256",
  "installer.sh",
  "installer.ps1",
  "package_linux_amd64.deb",
  "package_windows_amd64.msi",
  "package_macOS_universal.pkg",
];

/** @hime5 vpa-dependencies.test.pick-asset.zero */
const ZERO = 0;

/** @hime5 vpa-dependencies.test.pick-asset.one */
const ONE = 1;

/** @hime5 vpa-dependencies.test.pick-asset.fixed-seeds */
const FIXED_SEEDS: readonly number[] = [ONE];

/** @hime5 vpa-dependencies.test.pick-asset.max-noise */
const MAX_NOISE = 5;

/** @hime5 vpa-dependencies.test.pick-asset.max-rotate */
const MAX_ROTATE = 16;

/** @hime5 vpa-dependencies.test.pick-asset.field-check */
interface FieldCheck {
  readonly observations: readonly Observation[];
  readonly checkpoint: string;
  readonly law: string;
  readonly expected: unknown;
}

const observedAt = (observations: readonly Observation[], checkpoint: string): unknown => {
  for (const entry of observations) {
    if (entry.checkpoint === checkpoint) {
      return entry.value;
    }
  }
  return { missingCheckpoint: checkpoint };
};

const checkField = ({ observations, checkpoint, law, expected }: FieldCheck): Verdict =>
  differs(checkpoint, law, observedAt(observations, checkpoint), expected) ?? pass;

const combineVerdicts = (verdicts: readonly Verdict[]): Verdict => {
  for (const verdict of verdicts) {
    if (verdict.kind === "violation") {
      return verdict;
    }
  }
  return pass;
};

const rotate = <Item>(items: readonly Item[], offset: number): readonly Item[] => {
  if (items.length === ZERO) {
    return items;
  }
  const splitAt = offset % items.length;
  return [...Arr.drop(items, splitAt), ...Arr.take(items, splitAt)];
};

const assetForPlatform = (tool: string, layout: "rust" | "go" | "gh", platform: string): string => {
  if (layout === "rust") {
    const triples: Readonly<Record<string, string>> = {
      "linux-x64": `${tool}-x86_64-unknown-linux-gnu.tar.xz`,
      "linux-arm64": `${tool}-aarch64-unknown-linux-gnu.tar.xz`,
      "darwin-x64": `${tool}-x86_64-apple-darwin.tar.xz`,
      "darwin-arm64": `${tool}-aarch64-apple-darwin.tar.xz`,
      "win32-x64": `${tool}-x86_64-pc-windows-msvc.zip`,
    };
    return triples[platform] ?? "";
  }
  if (layout === "go") {
    const goAssets: Readonly<Record<string, string>> = {
      "linux-x64": `${tool}_1.2.3_linux_amd64.tar.gz`,
      "linux-arm64": `${tool}_1.2.3_linux_arm64.tar.gz`,
      "darwin-x64": `${tool}_1.2.3_darwin_amd64.tar.gz`,
      "darwin-arm64": `${tool}_1.2.3_darwin_arm64.tar.gz`,
      "win32-x64": `${tool}_1.2.3_windows_amd64.tar.gz`,
    };
    return goAssets[platform] ?? "";
  }
  const ghAssets: Readonly<Record<string, string>> = {
    "linux-x64": `${tool}_2.0.0_linux_amd64.tar.gz`,
    "linux-arm64": `${tool}_2.0.0_linux_arm64.tar.gz`,
    "darwin-x64": `${tool}_2.0.0_macOS_amd64.zip`,
    "darwin-arm64": `${tool}_2.0.0_macOS_arm64.zip`,
    "win32-x64": `${tool}_2.0.0_windows_amd64.zip`,
  };
  return ghAssets[platform] ?? "";
};

const expectedLinuxAsset = (tool: string, linuxZipOnly: boolean, hasLinuxGnu: boolean): string => {
  if (linuxZipOnly) {
    return "";
  }
  if (hasLinuxGnu) {
    return `${tool}-1.0.0-x86_64-unknown-linux-gnu.tar.gz`;
  }
  return `${tool}-1.0.0-x86_64-unknown-linux-musl.tar.gz`;
};

const expectedWindowsAsset = (tool: string, hasWindowsMsvc: boolean): string => {
  if (hasWindowsMsvc) {
    return `${tool}-1.0.0-x86_64-pc-windows-msvc.zip`;
  }
  return `${tool}-1.0.0-x86_64-pc-windows-gnu.zip`;
};

const buildLinuxAssets = (
  tool: string,
  linuxZipOnly: boolean,
  hasLinuxGnu: boolean,
): readonly string[] => {
  if (linuxZipOnly) {
    return [`${tool}-linux-x64.zip`];
  }
  if (hasLinuxGnu) {
    return [
      `${tool}-1.0.0-x86_64-unknown-linux-gnu.tar.gz`,
      `${tool}-1.0.0-x86_64-unknown-linux-musl.tar.gz`,
    ];
  }
  return [`${tool}-1.0.0-x86_64-unknown-linux-musl.tar.gz`];
};

const buildWindowsAssets = (tool: string, hasWindowsMsvc: boolean): readonly string[] => {
  if (hasWindowsMsvc) {
    return [`${tool}-1.0.0-x86_64-pc-windows-msvc.zip`, `${tool}-1.0.0-x86_64-pc-windows-gnu.zip`];
  }
  return [`${tool}-1.0.0-x86_64-pc-windows-gnu.zip`];
};

const optionText = (value: Option.Option<string>): string => Option.getOrElse(value, () => "");

oracleProperty({
  id: "vpa-dependencies.pick-asset.target-selection",
  owns: ["src/install-tools/pick-asset.ts#pickAsset"],
  law: {
    statement:
      "pickAsset selects the unique matching platform archive across Rust, Go, and GitHub release layouts regardless of asset ordering, ignores non-archive noise and sibling build names, and never misreads an OS token inside the tool name itself.",
    authority: AUTHORITY,
    limits:
      "Evaluated over the five supported platforms with one matching archive per platform plus distractors.",
  },
  histories: {
    arbitrary: record({
      platform: constantFrom(...PLATFORMS),
      tool: constantFrom(...TOOL_NAMES),
      layout: constantFrom("rust", "go", "gh"),
      noise: shuffledSubarray([...NOISE_ASSETS], { minLength: ZERO, maxLength: MAX_NOISE }),
      rotation: integer({ min: ZERO, max: MAX_ROTATE }),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => {
    const expected = assetForPlatform(plan.tool, plan.layout, plan.platform);
    return { picked: expected, rotated: expected };
  },
  driver: (plan, observe) => {
    const primary = pipe(
      PLATFORMS,
      Arr.map((plat) => assetForPlatform(plan.tool, plan.layout, plat)),
    );
    const distractors = [
      ...plan.noise,
      `${plan.tool}-contrib_1.2.3_linux_amd64.tar.gz`,
      `${assetForPlatform(plan.tool, plan.layout, plan.platform)}.sha256`,
      `${assetForPlatform(plan.tool, plan.layout, plan.platform)}.sig`,
    ];
    const assets = [...distractors, ...primary];
    const rotated = rotate(assets, plan.rotation);
    observe("picked", optionText(pickAsset(plan.platform, [plan.tool], assets)));
    observe("rotated", optionText(pickAsset(plan.platform, [plan.tool], rotated)));
  },
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField({
        observations,
        checkpoint: "picked",
        law: "pickAsset chooses the matching platform archive",
        expected: expected.picked,
      }),
      checkField({
        observations,
        checkpoint: "rotated",
        law: "pickAsset is invariant to asset order",
        expected: expected.rotated,
      }),
    ]),
});

oracleProperty({
  id: "vpa-dependencies.pick-asset.libc-and-format-rules",
  owns: ["src/install-tools/pick-asset.ts#pickAsset"],
  law: {
    statement:
      "pickAsset prefers gnu over musl on Linux (falling back to musl when gnu is absent), prefers msvc over gnu on Windows, rejects .zip archives on Linux, and returns Option.none() when no archive targets the requested platform.",
    authority: AUTHORITY,
    limits: "Evaluated on synthetic Linux and Windows release sets with explicit libc variants.",
  },
  histories: {
    arbitrary: record({
      tool: constantFrom(...TOOL_NAMES),
      hasLinuxGnu: boolean(),
      hasWindowsMsvc: boolean(),
      linuxZipOnly: boolean(),
      rotation: integer({ min: ZERO, max: MAX_ROTATE }),
    }),
    runs: RUNS,
    fixedSeeds: FIXED_SEEDS,
  },
  model: (plan) => ({
    linux: expectedLinuxAsset(plan.tool, plan.linuxZipOnly, plan.hasLinuxGnu),
    windows: expectedWindowsAsset(plan.tool, plan.hasWindowsMsvc),
    missing: "",
  }),
  driver: (plan, observe) => {
    const linuxAssets = buildLinuxAssets(plan.tool, plan.linuxZipOnly, plan.hasLinuxGnu);
    const windowsAssets = buildWindowsAssets(plan.tool, plan.hasWindowsMsvc);
    const rotatedLinux = rotate(linuxAssets, plan.rotation);
    const rotatedWindows = rotate(windowsAssets, plan.rotation);
    const allAssets = ["source.tar.gz", ...linuxAssets, ...windowsAssets];
    observe("linux", optionText(pickAsset("linux-x64", [plan.tool], rotatedLinux)));
    observe("windows", optionText(pickAsset("win32-x64", [plan.tool], rotatedWindows)));
    observe("missing", optionText(pickAsset("linux-arm64", [plan.tool], allAssets)));
  },
  check: (_plan, observations, expected) =>
    combineVerdicts([
      checkField({
        observations,
        checkpoint: "linux",
        law: "Linux prefers gnu, falls back to musl, and rejects zip",
        expected: expected.linux,
      }),
      checkField({
        observations,
        checkpoint: "windows",
        law: "Windows prefers msvc over gnu",
        expected: expected.windows,
      }),
      checkField({
        observations,
        checkpoint: "missing",
        law: "Returns Option.none() when no asset matches the platform",
        expected: expected.missing,
      }),
    ]),
});
