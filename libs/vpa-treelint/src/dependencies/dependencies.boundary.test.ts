import { layer as nodeServices } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { toJson } from "@r_masseater/quinvaro";
import { lintFiles } from "@r_masseater/vpa-lintframe/testing";
import { Array as Arr, Effect, pipe } from "effect";
import { expect } from "vite-plus/test";

import { treelint } from "#/linter.ts";

import { dependencies } from "./index.ts";

type Rules = NonNullable<ReturnType<typeof treelint>["settings"]["Type"]["rules"]>;

/** @hime5 vpa-treelint.test.dependencies.workspace */
const WORKSPACE = 'packages:\n  - "libs/*"\n  - "!libs/skipped"\n';

type Found = Effect.Effect<
  readonly string[],
  Effect.Error<ReturnType<typeof lintFiles>>,
  Effect.Services<ReturnType<typeof lintFiles>>
>;

const found = (files: Readonly<Record<string, string>>, rules: Rules): Found =>
  pipe(
    lintFiles(treelint(), {
      files,
      settings: { plugins: { dependencies: dependencies() }, rules },
    }),
    Effect.map(
      Arr.map(
        ({ file, line, column, message }) => `${file}:${String(line)}:${String(column)} ${message}`,
      ),
    ),
  );

layer(nodeServices)("the dependency rules and banned packages", (it) => {
  it.effect("reports a banned package in the workspaces only", () =>
    Effect.gen(function* ban() {
      const files = {
        "pnpm-workspace.yaml": WORKSPACE,
        "package.json": toJson({ devDependencies: { eslint: "9.0.0" } }),
        "libs/a/package.json": toJson({
          dependencies: { "@eslint/js": "9.0.0", effect: "4.0.0" },
        }),
        "libs/skipped/package.json": toJson({ dependencies: { eslint: "9.0.0" } }),
        "fixtures/package.json": toJson({ dependencies: { eslint: "9.0.0" } }),
      };
      const rules: Rules = {
        "dependencies/banned": [
          "error",
          { dependencies: { "Oxlint replaces it": ["eslint", "@eslint/*"] } },
        ],
      };
      const problems = yield* found(files, rules);

      expect(problems).toMatchInlineSnapshot(`
        [
          "libs/a/package.json:1:18 dependencies.@eslint/js is banned: Oxlint replaces it",
          "package.json:1:21 devDependencies.eslint is banned: Oxlint replaces it",
        ]
      `);
    }),
  );
});

layer(nodeServices)("the dependency rules and allowed packages", (it) => {
  it.effect("allows a banned package by workspace, section and neighbor", () =>
    Effect.gen(function* allow() {
      const files = {
        "pnpm-workspace.yaml": WORKSPACE,
        "package.json": toJson({ dependencies: { react: "19.0.0" } }),
        "libs/a/package.json": toJson({
          dependencies: { react: "19.0.0" },
          devDependencies: { react: "19.0.0" },
        }),
        "libs/video/package.json": toJson({
          dependencies: { react: "19.0.0", remotion: "4.0.0" },
        }),
      };
      const rules: Rules = {
        "dependencies/banned": [
          "error",
          {
            dependencies: { "Solid replaces it": ["react"] },
            allowed: {
              "Remotion draws with it": {
                workspaces: ["**"],
                dependencies: ["react"],
                beside: ["remotion", "@remotion/*"],
              },
              "a tests with it": {
                workspaces: ["./libs/a"],
                dependencies: ["react"],
                fields: ["devDependencies"],
              },
              "the root shows it": { workspaces: ["."], dependencies: ["react"] },
            },
          },
        ],
      };
      const problems = yield* found(files, rules);

      expect(problems).toMatchInlineSnapshot(`
        [
          "libs/a/package.json:1:18 dependencies.react is banned: Solid replaces it",
        ]
      `);
    }),
  );
});

layer(nodeServices)("the dependency rules and exact versions", (it) => {
  it.effect("asks for exact versions in the dependencies of the chosen workspaces", () =>
    Effect.gen(function* pin() {
      const files = {
        "pnpm-workspace.yaml": WORKSPACE,
        "libs/a/package.json": toJson({
          dependencies: { effect: "^4.0.0", semver: "7.0.0" },
          devDependencies: { vite: "^8.0.0" },
        }),
        "libs/b/package.json": toJson({ dependencies: { effect: "^4.0.0" } }),
      };
      const rules: Rules = {
        "dependencies/exact": ["error", { workspaces: { "a is an app": ["libs/a"] } }],
      };
      const problems = yield* found(files, rules);

      expect(problems).toMatchInlineSnapshot(`
        [
          "libs/a/package.json:1:18 dependencies.effect must be an exact version: a is an app",
        ]
      `);
    }),
  );
});

layer(nodeServices)("the dependency rules and versions in several workspaces", (it) => {
  it.effect("compares the specifiers and the peer ranges of the workspaces", () =>
    Effect.gen(function* compare() {
      const files = {
        "pnpm-workspace.yaml": WORKSPACE,
        "libs/a/package.json": toJson({
          dependencies: { effect: "4.0.0", own: "workspace:*" },
          peerDependencies: { vite: "^7.0.0", node: "catalog:" },
        }),
        "libs/b/package.json": toJson({
          devDependencies: { effect: "4.1.0" },
          dependencies: { own: "1.0.0", shared: "1.0.0" },
          peerDependencies: { vite: "^8.0.0", node: "^26.0.0", effect: "^4.0.0" },
        }),
        "libs/c/package.json": toJson({ dependencies: { effect: "3.0.0", shared: "1.0.0" } }),
      };
      const rules: Rules = {
        "dependencies/same-specifier": ["error", { exactWorkspaces: ["libs/c"] }],
        "dependencies/peer-ranges": "error",
      };
      const problems = yield* found(files, rules);

      expect(problems).toMatchInlineSnapshot(`
        [
          "libs/a/package.json:1:18 dependencies.effect is 4.0.0, and other workspaces give another specifier: libs/b/package.json devDependencies 4.1.0",
          "libs/a/package.json:1:76 peerDependencies.vite is ^7.0.0, and the peer ranges do not intersect with: libs/b/package.json peerDependencies ^8.0.0",
          "libs/b/package.json:1:21 devDependencies.effect is 4.1.0, and other workspaces give another specifier: libs/a/package.json dependencies 4.0.0",
          "libs/b/package.json:1:107 peerDependencies.vite is ^8.0.0, and the peer ranges do not intersect with: libs/a/package.json peerDependencies ^7.0.0",
        ]
      `);
    }),
  );
});
