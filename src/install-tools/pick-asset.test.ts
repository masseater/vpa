import { describe, expect, it } from "@effect/vitest";
import { Option } from "effect";

import { pickAsset } from "./pick-asset.ts";

/**
 * Release assets of Weaver, named by Rust target triples with installers and checksums mixed in.
 * @hime5 vite-plus-adopt.test.pick-asset.weaver-assets
 */
const WEAVER = [
  "dist-manifest.json",
  "sha256.sum",
  "source.tar.gz",
  "source.tar.gz.sha256",
  "weaver-aarch64-apple-darwin.tar.xz",
  "weaver-aarch64-apple-darwin.tar.xz.sha256",
  "weaver-aarch64-unknown-linux-gnu.tar.xz",
  "weaver-aarch64-unknown-linux-gnu.tar.xz.sha256",
  "weaver-installer.ps1",
  "weaver-installer.sh",
  "weaver-x86_64-apple-darwin.tar.xz",
  "weaver-x86_64-pc-windows-msvc.msi",
  "weaver-x86_64-pc-windows-msvc.zip",
  "weaver-x86_64-unknown-linux-gnu.tar.xz",
  "weaver-x86_64-unknown-linux-musl.tar.xz",
];

/**
 * Release assets of the OpenTelemetry Collector, where the plain binary sits among other
 * distributions.
 * @hime5 vite-plus-adopt.test.pick-asset.otelcol-assets
 */
const OTELCOL = [
  "checksums.txt",
  "otelcol-contrib_0.166.0_linux_amd64.tar.gz",
  "otelcol-k8s_0.166.0_linux_amd64.tar.gz",
  "otelcol_0.166.0_darwin_amd64.tar.gz",
  "otelcol_0.166.0_darwin_arm64.tar.gz",
  "otelcol_0.166.0_linux_386.tar.gz",
  "otelcol_0.166.0_linux_amd64.deb",
  "otelcol_0.166.0_linux_amd64.tar.gz",
  "otelcol_0.166.0_linux_amd64.tar.gz.sig",
  "otelcol_0.166.0_linux_arm64.tar.gz",
  "otelcol_0.166.0_linux_armv7.tar.gz",
  "otelcol_0.166.0_linux_ppc64le.tar.gz",
  "otelcol_0.166.0_linux_riscv64.tar.gz",
  "otelcol_0.166.0_linux_s390x.tar.gz",
  "otelcol_0.166.0_windows_386.tar.gz",
  "otelcol_0.166.0_windows_amd64.msi",
  "otelcol_0.166.0_windows_amd64.tar.gz",
];

/**
 * Release assets of ripgrep, offering only musl on Linux and both gnu and msvc on Windows.
 * @hime5 vite-plus-adopt.test.pick-asset.ripgrep-assets
 */
const RIPGREP = [
  "ripgrep-15.1.0-aarch64-apple-darwin.tar.gz",
  "ripgrep-15.1.0-aarch64-unknown-linux-gnu.tar.gz",
  "ripgrep-15.1.0-x86_64-apple-darwin.tar.gz",
  "ripgrep-15.1.0-x86_64-pc-windows-gnu.zip",
  "ripgrep-15.1.0-x86_64-pc-windows-msvc.zip",
  "ripgrep-15.1.0-x86_64-unknown-linux-musl.tar.gz",
  "ripgrep_15.1.0-1_amd64.deb",
];

/**
 * Release assets of the GitHub CLI, named with macOS and shipping zips for macOS and Windows.
 * @hime5 vite-plus-adopt.test.pick-asset.gh-assets
 */
const GH = [
  "gh_2.83.0_checksums.txt",
  "gh_2.83.0_linux_amd64.deb",
  "gh_2.83.0_linux_amd64.tar.gz",
  "gh_2.83.0_linux_arm64.tar.gz",
  "gh_2.83.0_macOS_amd64.zip",
  "gh_2.83.0_macOS_arm64.zip",
  "gh_2.83.0_macOS_universal.pkg",
  "gh_2.83.0_windows_amd64.msi",
  "gh_2.83.0_windows_amd64.zip",
];

describe("pickAsset", () => {
  it.each([
    ["linux-x64", "weaver-x86_64-unknown-linux-gnu.tar.xz"],
    ["linux-arm64", "weaver-aarch64-unknown-linux-gnu.tar.xz"],
    ["darwin-x64", "weaver-x86_64-apple-darwin.tar.xz"],
    ["darwin-arm64", "weaver-aarch64-apple-darwin.tar.xz"],
    ["win32-x64", "weaver-x86_64-pc-windows-msvc.zip"],
  ])("picks the %s archive of a Rust target triple", (platform, expected) => {
    expect(pickAsset(platform, ["weaver"], WEAVER)).toStrictEqual(Option.some(expected));
  });

  it.each([
    ["linux-x64", "otelcol_0.166.0_linux_amd64.tar.gz"],
    ["linux-arm64", "otelcol_0.166.0_linux_arm64.tar.gz"],
    ["darwin-x64", "otelcol_0.166.0_darwin_amd64.tar.gz"],
    ["darwin-arm64", "otelcol_0.166.0_darwin_arm64.tar.gz"],
    ["win32-x64", "otelcol_0.166.0_windows_amd64.tar.gz"],
  ])("picks the %s archive of the named binary among other builds", (platform, expected) => {
    expect(pickAsset(platform, ["otelcol"], OTELCOL)).toStrictEqual(Option.some(expected));
  });
});

describe("pickAsset on other release layouts", () => {
  it.each([
    ["linux-x64", "ripgrep-15.1.0-x86_64-unknown-linux-musl.tar.gz"],
    ["win32-x64", "ripgrep-15.1.0-x86_64-pc-windows-msvc.zip"],
  ])("falls back to musl and prefers msvc on %s", (platform, expected) => {
    expect(pickAsset(platform, ["rg", "ripgrep"], RIPGREP)).toStrictEqual(Option.some(expected));
  });

  it.each([
    ["darwin-arm64", Option.some("gh_2.83.0_macOS_arm64.zip")],
    ["linux-x64", Option.some("gh_2.83.0_linux_amd64.tar.gz")],
    ["win32-x64", Option.some("gh_2.83.0_windows_amd64.zip")],
  ])("reads macOS and zip on %s", (platform, expected) => {
    expect(pickAsset(platform, ["gh"], GH)).toStrictEqual(expected);
  });

  it("finds nothing when no asset is built for the platform", () => {
    expect(
      pickAsset("linux-arm64", ["tool"], ["source.tar.gz", "tool-x86_64-unknown-linux-gnu.tgz"]),
    ).toStrictEqual(Option.none());
  });

  it("does not take a zip on Linux, where tar cannot read it", () => {
    expect(pickAsset("linux-x64", ["tool"], ["tool-linux-x64.zip"])).toStrictEqual(Option.none());
  });

  it("does not read an operating system out of the tool's own name", () => {
    expect(
      pickAsset(
        "linux-x64",
        ["win-tool"],
        ["win-tool-linux-x64.tar.gz", "win-tool-windows-x64.zip"],
      ),
    ).toStrictEqual(Option.some("win-tool-linux-x64.tar.gz"));
  });
});
