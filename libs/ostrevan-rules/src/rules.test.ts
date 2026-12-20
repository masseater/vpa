import { describe, it } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import type { Dependency, DependencyRule, RuleInput } from "@r_masseater/ostrevan";
import { Array as Arr, Effect, Option, pipe } from "effect";
import type { Schema } from "effect";

import { banned } from "./banned.ts";
import { exactDependencies } from "./exact-dependencies.ts";
import { peerRanges } from "./peer-ranges.ts";
import { sameSpecifier } from "./same-specifier.ts";

/** @hime5 ostrevan-rules.test.rules.siblings */
type Siblings = Readonly<Record<string, RuleInput["options"]>>;

/** @hime5 ostrevan-rules.test.rules.run */
interface Run {
  readonly rule: DependencyRule;
  readonly dependencies: readonly Dependency[];
  readonly options?: RuleInput["options"];
  readonly siblings?: Siblings;
}

const manifestsOf = ({
  rule,
  dependencies,
  options = {},
  siblings = {},
}: Run): Effect.Effect<readonly string[], Schema.SchemaError> =>
  rule
    .check({
      dependencies,
      options,
      optionsOf: (name) => Option.fromUndefinedOr(siblings[name]),
    })
    .pipe(
      Effect.map((found) =>
        pipe(
          found,
          Arr.map(({ file }) => file),
        ),
      ),
    );

const dependency = (manifest: string, name: string, specifier: string): Dependency => ({
  manifest,
  field: "dependencies",
  name,
  specifier,
});

const inField =
  (field: Dependency["field"]) =>
  (declared: Dependency): Dependency => ({ ...declared, field });

const dev = inField("devDependencies");

const peer = inField("peerDependencies");

/** @hime5 ostrevan-rules.test.rules.sdk */
const SDK = "@opentelemetry/sdk-node";

/** @hime5 ostrevan-rules.test.rules.bans */
const BANS = { "use auto-instrumentation": ["@opentelemetry/sdk-*"] };

/** @hime5 ostrevan-rules.test.rules.banned */
const bans = Effect.gen(function* bans() {
  const found = yield* manifestsOf({
    rule: banned,
    options: BANS,
    siblings: {
      allowed: {
        "otlp tests": {
          workspaces: ["libs/otlp"],
          dependencies: ["@opentelemetry/sdk-*"],
          fields: ["devDependencies"],
        },
      },
    },
    dependencies: [
      dependency("package.json", SDK, "1.0.0"),
      dev(dependency("libs/otlp/package.json", SDK, "1.0.0")),
      dependency("libs/otlp/package.json", SDK, "1.0.0"),
      dependency("libs/web/package.json", "effect", "1.0.0"),
    ],
  });
  deepStrictEqual(found, ["package.json", "libs/otlp/package.json"]);
});

/** @hime5 ostrevan-rules.test.rules.exact */
const exact = Effect.gen(function* exact() {
  const found = yield* manifestsOf({
    rule: exactDependencies,
    options: { "read from a lockfile of its own": ["plugins/*"] },
    dependencies: [
      dependency("plugins/a/package.json", "effect", "^4.0.0"),
      dependency("plugins/b/package.json", "effect", "4.0.0"),
      dev(dependency("plugins/c/package.json", "vitest", "^5.0.0")),
      dependency("libs/web/package.json", "effect", "^4.0.0"),
    ],
  });
  deepStrictEqual(found, ["plugins/a/package.json"]);
});

/** @hime5 ostrevan-rules.test.rules.same */
const same = Effect.gen(function* same() {
  const found = yield* manifestsOf({
    rule: sameSpecifier,
    siblings: { "exact-dependencies": { pinned: ["plugins/*"] } },
    dependencies: [
      dependency("libs/a/package.json", "effect", "catalog:"),
      dependency("libs/b/package.json", "effect", "catalog:"),
      dependency("libs/c/package.json", "effect", "workspace:*"),
      dependency("plugins/d/package.json", "effect", "4.0.0"),
      dev(dependency("libs/a/package.json", "vitest", "^5.0.0")),
      dev(dependency("libs/b/package.json", "vitest", "^4.0.0")),
    ],
  });
  deepStrictEqual(found, ["libs/a/package.json", "libs/b/package.json"]);
});

/** @hime5 ostrevan-rules.test.rules.peers */
const peers = Effect.gen(function* peers() {
  const found = yield* manifestsOf({
    rule: peerRanges,
    dependencies: [
      peer(dependency("libs/a/package.json", "vite-plus", ">=1.4.0")),
      peer(dependency("libs/b/package.json", "vite-plus", "^1.5.0")),
      peer(dependency("libs/a/package.json", "effect", "^3.0.0")),
      peer(dependency("libs/b/package.json", "effect", "^4.0.0")),
    ],
  });
  deepStrictEqual(found, ["libs/a/package.json", "libs/b/package.json"]);
});

describe("ostrevan-rules", () => {
  it.effect("bans a dependency in every workspace that allowed does not name", () => bans);

  it.effect("requires exact versions in the dependencies of the listed workspaces", () => exact);

  it.effect(
    "requires one specifier per dependency, except workspace links and pinned ones",
    () => same,
  );

  it.effect("requires the peer ranges of one dependency to meet", () => peers);
});
