import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { DEPENDENCY_SECTION } from "@r_masseater/node-repo/kestrion";
import { Effect, Layer } from "effect";

import type { Dependency } from "#/workspace.ts";

import { checkDependencies } from "./dependency-rules.ts";

/** Builds a runtime dependency entry of a manifest. */
const used = (manifest: string, name: string, specifier: string): Dependency => ({
  manifest,
  field: DEPENDENCY_SECTION.dependencies,
  name,
  specifier,
});

/** Builds a vite-plus peer dependency entry of a manifest. */
const peer = (manifest: string, specifier: string): Dependency => ({
  manifest,
  field: DEPENDENCY_SECTION.peerDependencies,
  name: "vite-plus",
  specifier,
});

/**
 * Checks that a dependency matching a banned glob is reported with its reason.
 * @hime5 vite-plus-adopt.test.dependency-rules.reports-banned
 */
const reportsBannedDependencies = Effect.sync(() => {
  deepStrictEqual(
    checkDependencies({ banned: { "use vite-plus/test": ["vitest", "@vitest/*"] } }, [
      used("libs/a/package.json", "@vitest/ui", "5.0.0"),
      used("libs/a/package.json", "effect", "4.1.2"),
    ]),
    [
      {
        rule: "banned",
        file: "libs/a/package.json",
        message: "dependencies.@vitest/ui is banned: use vite-plus/test",
      },
    ],
  );
});

/**
 * Checks that workspaces naming one dependency with different specifiers are reported.
 * @hime5 vite-plus-adopt.test.dependency-rules.reports-mismatched-specifiers
 */
const reportsMismatchedSpecifiers = Effect.sync(() => {
  deepStrictEqual(
    checkDependencies({}, [
      used("a/package.json", "effect", "4.1.2"),
      used("b/package.json", "effect", "4.1.1"),
      used("c/package.json", "effect", "workspace:*"),
    ]),
    [
      {
        rule: "same-specifier",
        file: "a/package.json",
        message:
          "dependencies.effect is 4.1.2, and other workspaces give another specifier: b/package.json dependencies 4.1.1",
      },
      {
        rule: "same-specifier",
        file: "b/package.json",
        message:
          "dependencies.effect is 4.1.1, and other workspaces give another specifier: a/package.json dependencies 4.1.2",
      },
    ],
  );
});

/**
 * Checks that peer ranges that overlap pass.
 * @hime5 vite-plus-adopt.test.dependency-rules.accepts-intersecting-peers
 */
const acceptsIntersectingPeers = Effect.sync(() => {
  const peers = [peer("a/package.json", ">=1.4.0"), peer("b/package.json", "^1.5.0")];
  deepStrictEqual(checkDependencies({}, peers), []);
});

/**
 * Checks that peer ranges with no common version are reported on both manifests.
 * @hime5 vite-plus-adopt.test.dependency-rules.reports-disjoint-peers
 */
const reportsDisjointPeers = Effect.sync(() => {
  deepStrictEqual(
    checkDependencies({}, [peer("a/package.json", "^1.0.0"), peer("b/package.json", "^2.0.0")]),
    [
      {
        rule: "peer-ranges",
        file: "a/package.json",
        message:
          "peerDependencies.vite-plus is ^1.0.0, and the peer ranges do not intersect with: b/package.json peerDependencies ^2.0.0",
      },
      {
        rule: "peer-ranges",
        file: "b/package.json",
        message:
          "peerDependencies.vite-plus is ^2.0.0, and the peer ranges do not intersect with: a/package.json peerDependencies ^1.0.0",
      },
    ],
  );
});

/**
 * Workspaces read as git dependencies, which must pin exact versions.
 * @hime5 vite-plus-adopt.test.dependency-rules.exact-workspaces
 */
const EXACT = { "read as a git dependency": ["libs/ui"] };

/**
 * Checks that a range in a standalone workspace is reported and its dependencies stay out of the
 * specifier comparison.
 * @hime5 vite-plus-adopt.test.dependency-rules.requires-exact-versions
 */
const requiresExactVersionsInStandaloneWorkspaces = Effect.sync(() => {
  deepStrictEqual(
    checkDependencies({ exactDependencies: EXACT }, [
      used("libs/ui/package.json", "effect", "^4.1.2"),
      used("libs/ui/package.json", "clsx", "2.1.1"),
      used("apps/web/package.json", "clsx", "catalog:"),
      used("apps/web/package.json", "effect", "catalog:"),
    ]),
    [
      {
        rule: "exact-dependencies",
        file: "libs/ui/package.json",
        message: "dependencies.effect must be an exact version: read as a git dependency",
      },
    ],
  );
});

/**
 * Checks that dev dependencies of standalone workspaces are still compared with other workspaces.
 * @hime5 vite-plus-adopt.test.dependency-rules.checks-other-fields
 */
const checksOtherFieldsOfStandaloneWorkspaces = Effect.sync(() => {
  deepStrictEqual(
    checkDependencies({ exactDependencies: EXACT }, [
      {
        ...used("libs/ui/package.json", "effect", "catalog:"),
        field: DEPENDENCY_SECTION.devDependencies,
      },
      used("apps/web/package.json", "effect", "4.1.2"),
    ]),
    [
      {
        rule: "same-specifier",
        file: "libs/ui/package.json",
        message:
          "devDependencies.effect is catalog:, and other workspaces give another specifier: apps/web/package.json dependencies 4.1.2",
      },
      {
        rule: "same-specifier",
        file: "apps/web/package.json",
        message:
          "dependencies.effect is 4.1.2, and other workspaces give another specifier: libs/ui/package.json devDependencies catalog:",
      },
    ],
  );
});

/**
 * Checks that an exception allows a banned dependency only in the workspaces and fields it names.
 * @hime5 vite-plus-adopt.test.dependency-rules.allows-banned-in-chosen
 */
const allowsBannedDependenciesInChosenWorkspaces = Effect.sync(() => {
  const rules = {
    banned: { "instrument with OpenTelemetry auto-instrumentation": ["@opentelemetry/sdk-*"] },
    allowed: {
      "the OTLP receiver is tested with the SDK": {
        workspaces: ["libs/vitest-otlp"],
        dependencies: ["@opentelemetry/sdk-*"],
        fields: ["devDependencies" as const],
      },
    },
  };
  deepStrictEqual(
    checkDependencies(rules, [
      {
        ...used("libs/vitest-otlp/package.json", "@opentelemetry/sdk-node", "0.301.0"),
        field: DEPENDENCY_SECTION.devDependencies,
      },
      used("libs/vitest-otlp/package.json", "@opentelemetry/sdk-trace-base", "2.0.0"),
      used("apps/web/package.json", "@opentelemetry/sdk-node", "0.301.0"),
    ]),
    [
      {
        rule: "banned",
        file: "libs/vitest-otlp/package.json",
        message:
          "dependencies.@opentelemetry/sdk-trace-base is banned: instrument with OpenTelemetry auto-instrumentation",
      },
      {
        rule: "banned",
        file: "apps/web/package.json",
        message:
          "dependencies.@opentelemetry/sdk-node is banned: instrument with OpenTelemetry auto-instrumentation",
      },
    ],
  );
});

/**
 * Checks that an exception naming the root workspace allows a banned dependency there.
 * @hime5 vite-plus-adopt.test.dependency-rules.allows-banned-in-root
 */
const allowsBannedDependenciesInTheRootWorkspace = Effect.sync(() => {
  const rules = {
    banned: { "instrument with OpenTelemetry auto-instrumentation": ["@opentelemetry/sdk-*"] },
    allowed: {
      "the root exports test spans": {
        workspaces: ["."],
        dependencies: ["@opentelemetry/sdk-*"],
      },
    },
  };
  deepStrictEqual(
    checkDependencies(rules, [
      {
        ...used("package.json", "@opentelemetry/sdk-node", "0.301.0"),
        field: DEPENDENCY_SECTION.devDependencies,
      },
    ]),
    [],
  );
});

layer(Layer.empty)("dependency rules", (it) => {
  it.effect(
    "allows a banned dependency in the root workspace when an exception names it as .",
    () => allowsBannedDependenciesInTheRootWorkspace,
  );

  it.effect(
    "allows a banned dependency in the workspaces and fields an exception names",
    () => allowsBannedDependenciesInChosenWorkspaces,
  );

  it.effect(
    "requires exact versions in the dependencies of standalone workspaces and leaves them out of the comparison",
    () => requiresExactVersionsInStandaloneWorkspaces,
  );

  it.effect(
    "still compares the other dependency fields of standalone workspaces",
    () => checksOtherFieldsOfStandaloneWorkspaces,
  );

  it.effect(
    "reports a dependency that matches a banned glob with its reason",
    () => reportsBannedDependencies,
  );

  it.effect(
    "reports packages that name one dependency with different specifiers",
    () => reportsMismatchedSpecifiers,
  );

  it.effect(
    "accepts different peer ranges that intersect when peers only need to intersect",
    () => acceptsIntersectingPeers,
  );

  it.effect("reports peer ranges that cannot both be satisfied", () => reportsDisjointPeers);
});
