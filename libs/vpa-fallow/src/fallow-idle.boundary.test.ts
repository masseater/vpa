import { layer as nodeLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { toJson } from "@r_masseater/quinvaro";
import { Array as Arr, Effect, String as Str, pipe } from "effect";

import { CLEAN_PROJECT, checked, directoryWith, placesOf } from "./fallow-check.test.fixture.ts";
import type { Files, FixtureServices } from "./fallow-check.test.fixture.ts";

type Settings = NonNullable<Parameters<typeof checked>[1]>;

type Finding = Effect.Success<ReturnType<typeof checked>>["findings"][number];

/** @hime5 vpa-fallow.test.fallow-idle.manifest */
const MANIFEST = { name: "fixture", type: "module", main: "src/index.ts" };

/** @hime5 vpa-fallow.test.fallow-idle.full-project */
const FULL_PROJECT: Files = {
  ...CLEAN_PROJECT,
  "package.json": toJson({
    ...MANIFEST,
    dependencies: { "left-pad": "1.0.0", "@acme/pad": "1.0.0" },
  }),
  "src/index.ts": 'import "./one.ts";\n\nexport const used = 1;\n',
  "src/one.ts": 'import { two } from "./two.ts";\n\nexport const one = (): number => two(1);\n',
  "src/two.ts": Arr.join(
    [
      'import { one } from "./one.ts";',
      "",
      "export const two = (value: number): number => (value > 1 ? one() : value);",
      "export const three = 3;",
      "",
    ],
    "\n",
  ),
  "src/alone.ts": "export const alone = 1;\n",
  "src/orphan.ts": "export const orphan = 1;\n",
  "src/spare.ts": "export const spare = 1;\n",
  "old/a.ts": "export const old = 1;\n",
};

/** @hime5 vpa-fallow.test.fallow-idle.busy-settings */
const BUSY_SETTINGS: Settings = {
  entry: ["src/alone.ts"],
  ignoreDependencies: ["left-pad", "@acme/*"],
  ignorePatterns: ["old/**"],
  ignoreExports: [{ file: "src/two.ts", exports: ["three"] }],
  ignoreFindings: ["src/orphan.ts"],
  circularDependencies: { allow: [["src/one.ts", "src/two.ts"]] },
  duplicates: { ignore: ["src/two.ts"] },
  health: {
    maxCyclomatic: 1,
    ignore: ["src/one.ts"],
    thresholdOverrides: [{ files: ["src/two.ts"], maxCyclomatic: 5 }],
  },
  overrides: [{ files: ["src/spare.ts"], rules: { "unused-files": "off" } }],
};

/** @hime5 vpa-fallow.test.fallow-idle.idle-settings */
const IDLE_SETTINGS: Settings = {
  entry: ["src/index.ts"],
  ignoreDependencies: ["react", "@none/*"],
  ignorePatterns: ["gone/**"],
  ignoreExports: [
    { file: "gone/*.ts", exports: ["*"] },
    { file: "src/two.ts", exports: ["four"] },
  ],
  ignoreFindings: ["gone/**"],
  circularDependencies: { allow: [["src/one.ts", "src/alone.ts"]] },
  duplicates: { ignore: ["gone/**"] },
  health: {
    ignore: ["gone/**"],
    thresholdOverrides: [{ files: ["src/two.ts"], maxCyclomatic: 50 }],
  },
  overrides: [
    { files: ["gone/**"], rules: { "unused-exports": "off" } },
    { files: ["src/two.ts"], rules: { "coverage-gaps": "error" } },
  ],
};

const isAtSettings = ({ file }: Finding): boolean => file === "vite.config.ts";

const saidIn = (
  files: Files,
  settings: Settings,
  given: readonly string[] = [],
): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* said() {
    const root = yield* directoryWith(files);
    const { findings } = yield* checked(root, settings, given);
    return pipe(
      findings,
      Arr.filter((finding) => isAtSettings(finding) || finding.rule === "warning"),
      Arr.map(({ rule, message }) => `${rule}: ${message}`),
      Arr.join("\n"),
    );
  }).pipe(Effect.orDie);

const namedBy =
  (names: readonly string[]) =>
  (said: string): readonly string[] =>
    pipe(
      names,
      Arr.filter((name) => Str.includes(name)(said)),
    );

/** @hime5 vpa-fallow.test.fallow-idle.leaves-busy-settings */
const leavesBusySettings = Effect.gen(function* leavesBusySettings() {
  const root = yield* directoryWith(FULL_PROJECT);
  const outcome = yield* checked(root, BUSY_SETTINGS);
  deepStrictEqual(placesOf(outcome), []);
});

/** @hime5 vpa-fallow.test.fallow-idle.reports-idle-settings */
const reportsIdleSettings = Effect.gen(function* reportsIdleSettings() {
  const root = yield* directoryWith(FULL_PROJECT);
  const { findings } = yield* checked(root, IDLE_SETTINGS);
  const idle = pipe(findings, Arr.filter(isAtSettings));
  deepStrictEqual(placesOf({ findings: idle }), [
    "circular-dependencies-allow-unmatched vite.config.ts",
    "duplicates-ignore-unmatched vite.config.ts",
    "entry-pattern-redundant vite.config.ts",
    "health-ignore-unmatched vite.config.ts",
    "ignore-dependencies-entry-redundant vite.config.ts",
    "ignore-dependencies-glob-unmatched vite.config.ts",
    "ignore-exports-file-unmatched vite.config.ts",
    "ignore-exports-name-unmatched vite.config.ts",
    "ignore-findings-pattern-unmatched vite.config.ts",
    "ignore-patterns-entry-redundant vite.config.ts",
    "override-files-unmatched vite.config.ts",
    "override-rule-ineffective vite.config.ts",
    "stale-threshold-override vite.config.ts",
  ]);
});

/** @hime5 vpa-fallow.test.fallow-idle.built-project */
const BUILT_PROJECT: Files = {
  ...CLEAN_PROJECT,
  ".gitignore": "node_modules\n.fallow\ngen\n",
  "gen/a.ts": "export const made = 1;\n",
};

/** @hime5 vpa-fallow.test.fallow-idle.built-settings */
const BUILT_SETTINGS: Settings = {
  ignorePatterns: ["gen/**"],
  health: { thresholdOverrides: [{ files: ["gen/a.ts"], maxCrap: 90 }] },
};

/** @hime5 vpa-fallow.test.fallow-idle.names-the-entry */
const namesTheEntry = Effect.gen(function* namesTheEntry() {
  const said = yield* saidIn(BUILT_PROJECT, BUILT_SETTINGS, ["src/index.ts"]);
  const wanted = [
    "ignore-patterns-entry-redundant: ignorePatterns entry 'gen/**'",
    'stale-threshold-override: health.thresholdOverrides entry {"files":["gen/a.ts"],"maxCrap":90}',
    "It has to go from where it is written: the fallow key of vite.config.ts, or the package that adds it to this key.",
    "An entry for files that only a build makes has to go as well",
  ];
  deepStrictEqual(namedBy(wanted)(said), wanted);
});

/** @hime5 vpa-fallow.test.fallow-idle.page */
const PAGE = "apps/web/app/page.tsx";

/** @hime5 vpa-fallow.test.fallow-idle.next-project */
const NEXT_PROJECT: Files = {
  ...CLEAN_PROJECT,
  "package.json": toJson({
    ...MANIFEST,
    private: true,
    workspaces: ["apps/*"],
    devDependencies: { next: "16.0.0" },
  }),
  "apps/web/package.json": toJson({ name: "web", private: true, scripts: { dev: "next dev" } }),
  [PAGE]: 'export default (): string => "page";\n',
};

/** @hime5 vpa-fallow.test.fallow-idle.tested-project */
const TESTED_PROJECT: Files = {
  ...CLEAN_PROJECT,
  "package.json": toJson({ ...MANIFEST, scripts: { test: "node --test test/a.test.ts" } }),
  "tsconfig.json": toJson({ compilerOptions: { strict: true, experimentalDecorators: true } }),
  "src/helper.ts": "export const helper = (): number => 1;\n",
  "test/fake.ts": Arr.join(
    [
      "const Inject = (): PropertyDecorator => () => {};",
      "",
      "export class Fake {",
      "  public visitNode(): void {}",
      "  @Inject() public thing = 1;",
      "}",
      "",
    ],
    "\n",
  ),
  "test/a.test.ts": Arr.join(
    [
      'import { helper } from "../src/helper.ts";',
      'import { Fake } from "./fake.ts";',
      "",
      "const fake = new Fake();",
      "console.log(helper(), fake);",
      "",
    ],
    "\n",
  ),
};

/** @hime5 vpa-fallow.test.fallow-idle.asks-each-run */
const asksEachRun = Effect.gen(function* asksEachRun() {
  const said = yield* Effect.all(
    [
      saidIn(NEXT_PROJECT, { production: true, entry: [PAGE, "src/index.ts"] }),
      saidIn(NEXT_PROJECT, { production: { health: true }, entry: [PAGE, "src/index.ts"] }),
      saidIn(TESTED_PROJECT, { production: true, ignoreFindings: ["src/helper.ts", "gone.ts"] }),
    ],
    { concurrency: "unbounded" },
  );
  const named = namedBy([PAGE, "src/index.ts", "src/helper.ts", "gone.ts"]);
  deepStrictEqual(pipe(said, Arr.map(named)), [["src/index.ts"], ["src/index.ts"], ["gone.ts"]]);
});

/** @hime5 vpa-fallow.test.fallow-idle.class-settings */
const CLASS_SETTINGS: Settings = {
  production: true,
  usedClassMembers: ["visit*", "leave*"],
  ignoreDecorators: ["Inject", "Gone"],
};

/** @hime5 vpa-fallow.test.fallow-idle.looks-at-every-file */
const looksAtEveryFile = Effect.gen(function* looksAtEveryFile() {
  const said = yield* saidIn(TESTED_PROJECT, CLASS_SETTINGS);
  deepStrictEqual(namedBy(["'visit*'", "'leave*'", "'Inject'", "'Gone'"])(said), [
    "'leave*'",
    "'Gone'",
  ]);
});

layer(nodeLayer)("idleFindings", (it) => {
  it.effect("leaves alone each setting that has an effect", () => leavesBusySettings);

  it.effect("reports each setting without effect at the settings", () => reportsIdleSettings);

  it.effect("names the entry and where it has to go, also with given files", () => namesTheEntry);

  it.effect("leaves alone a setting that only one of the runs needs", () => asksEachRun);

  it.effect("judges settings for class members by the run over every file", () => looksAtEveryFile);
});
