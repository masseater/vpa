import { layer as fixtureLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { run } from "@r_masseater/node-repo/process";
import type { defineTool, installAll } from "@r_masseater/vpa";
import { Array as Arr, Effect, FileSystem, Path, Record as Rec, Ref, Schema, pipe } from "effect";
import type { Scope } from "effect";

import { defineLinter } from "./index.ts";

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @hime5 vpa-lintframe.test.prepare.fixture-services */
type FixtureServices = Scope.Scope | ToolServices;

/** @hime5 vpa-lintframe.test.prepare.files */
const FILES = {
  "a.md": "one\n",
  "docs/b.md": "two\n",
  "docs/old/c.md": "three\n",
  "e.ts": "four\n",
};

/** @hime5 vpa-lintframe.test.prepare.most-secrets */
const MOST_SECRETS = 2;

/** @hime5 vpa-lintframe.test.prepare.secrets */
const SecretsSchema = Schema.Array(Schema.String).check(Schema.isMaxLength(MOST_SECRETS));

/** @hime5 vpa-lintframe.test.prepare.own */
const OwnSchema = Schema.Struct({
  secrets: Schema.optionalKey(SecretsSchema),
  tool: Schema.optionalKey(Schema.String),
});

type Definition = Parameters<typeof defineLinter<Rule, typeof OwnSchema.fields>>[0];

type Rule = Parameters<ReturnType<typeof defineLinter>["defineRule"]>[0];

/** @hime5 vpa-lintframe.test.prepare.received */
const received = Ref.makeUnsafe<readonly (typeof OwnSchema.Type)[]>([]);

const lint: Definition["lint"] = ({ settings }) =>
  Ref.update(received, Arr.append(settings)).pipe(Effect.as({ findings: [] }));

/** @hime5 vpa-lintframe.test.prepare.definition */
const DEFINITION: Definition = {
  files: ["**/*.md"],
  scope: "file",
  settings: OwnSchema,
  merge: { secrets: (lower, upper) => [...lower, ...upper] },
  lint,
};

/** @hime5 vpa-lintframe.test.prepare.notes */
const notes = defineLinter<Rule, typeof OwnSchema.fields>(DEFINITION);

/** @hime5 vpa-lintframe.test.prepare.whole */
const whole = defineLinter<Rule, typeof OwnSchema.fields>({ ...DEFINITION, scope: "repository" });

type Settings = Parameters<(typeof notes)["plan"]>[0]["settings"];

/** @hime5 vpa-lintframe.test.prepare.max */
const MaxSchema = Schema.Struct({ max: Schema.optionalKey(Schema.Finite) });

/** @hime5 vpa-lintframe.test.prepare.word */
const WordSchema = Schema.Struct({ word: Schema.String });

const pluginOf = (description: string): Readonly<{ rules: Readonly<Record<string, Rule>> }> =>
  notes.definePlugin({
    rules: {
      one: notes.defineRule({ meta: { description }, options: MaxSchema }),
      two: notes.defineRule({ meta: { description }, options: WordSchema }),
      plain: notes.defineRule({ meta: { description } }),
    },
  });

/** @hime5 vpa-lintframe.test.prepare.plugin */
const PLUGIN = pluginOf("Leaves no TODO");

/** @hime5 vpa-lintframe.test.prepare.other-plugin */
const OTHER_PLUGIN = pluginOf("Leaves no TODO");

/** @hime5 vpa-lintframe.test.prepare.plain */
const PLAIN: Settings = { plugins: { notes: PLUGIN }, rules: { "notes/plain": "error" } };

/** @hime5 vpa-lintframe.test.prepare.refused */
interface Refused {
  readonly name: string;
  readonly settings: Settings;
  readonly message: readonly string[];
}

/** @hime5 vpa-lintframe.test.prepare.clash */
const CLASH =
  "extends の層が plugins の同じ名前に別のプラグインを書いている。どちらかの名前を変える";

/** @hime5 vpa-lintframe.test.prepare.misfits */
const MISFITS = "ルールに渡したオプションが、ルールの受け取る形に合わない";

/** @hime5 vpa-lintframe.test.prepare.refused-settings */
const REFUSED: readonly Refused[] = [
  {
    name: "two plugins under one name in layers beside each other",
    settings: { extends: [PLAIN, { ...PLAIN, plugins: { notes: OTHER_PLUGIN } }] },
    message: [
      CLASH,
      '  notes: ["extends"][0]["plugins"]["notes"], ["extends"][1]["plugins"]["notes"]',
    ],
  },
  {
    name: "two plugins under one name in nested layers",
    settings: {
      extends: [{ extends: [PLAIN] }],
      plugins: { notes: OTHER_PLUGIN },
    },
    message: [
      CLASH,
      '  notes: ["extends"][0]["extends"][0]["plugins"]["notes"], ["plugins"]["notes"]',
    ],
  },
  {
    name: "two Rust plugins under one name",
    settings: {
      extends: [{ plugins: { rs: notes.nativePlugin("file:///left/Cargo.toml") } }],
      plugins: { rs: notes.nativePlugin("file:///right/Cargo.toml") },
    },
    message: [CLASH, '  rs: ["extends"][0]["plugins"]["rs"], ["plugins"]["rs"]'],
  },
  {
    name: "ids of rules that no plugin has, in every layer and also turned off",
    settings: {
      extends: [{ rules: { "notes/none": "off", "other/one": "error" } }],
      ...PLAIN,
      overrides: [{ files: ["docs/**"], rules: { "notes/three": "off" } }],
    },
    message: [
      "rules の id が plugins のどのルールにも無い",
      '  ["extends"][0]["rules"]["notes/none"]',
      '  ["extends"][0]["rules"]["other/one"]',
      '  ["overrides"][0]["rules"]["notes/three"]',
    ],
  },
  {
    name: "options that the rules do not take, also replaced ones and for no file",
    settings: {
      extends: [{ rules: { "notes/one": ["error", { maximum: 1 }] } }],
      plugins: { notes: PLUGIN },
      rules: { "notes/one": ["error", { max: 1 }], "notes/plain": ["error", { max: 1 }] },
      overrides: [
        {
          files: ["none/**"],
          rules: { "notes/one": ["error", { max: "1" }], "notes/two": "error" },
        },
      ],
    },
    message: [
      MISFITS,
      '  ["extends"][0]["rules"]["notes/one"][1]["maximum"]: この名前は無い。使えるのは max',
      '  ["rules"]["notes/plain"][1]["max"]: この名前は無い。受け取るオプションは 1 つも無い',
      '  ["overrides"][0]["rules"]["notes/one"][1]["max"]: Expected number, got "1"',
      '  ["overrides"][0]["rules"]["notes/two"]["word"]: 書かないといけない',
    ],
  },
  {
    name: "options that a remembered answer cannot be told apart by",
    settings: {
      plugins: { notes: PLUGIN },
      rules: { "notes/one": ["error", { max: Number.NaN }] },
    },
    message: [MISFITS, '  ["rules"]["notes/one"][1]["max"]: JSON で書ける値にする。今は NaN'],
  },
  {
    name: "own settings that add up to something that the linter does not take",
    settings: {
      extends: [{ secrets: ["one", "two"] }],
      ...PLAIN,
      secrets: ["three"],
    },
    message: [
      "extends と重ねた設定が、リンターの受け取る形に合わない",
      '  ["secrets"]: Expected a value with a length of at most 2, got ["one","two","three"]',
    ],
  },
];

const repository = (): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* directory() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-lintframe-" });
    yield* Effect.forEach(
      Rec.toEntries(FILES),
      ([file, text]) => {
        const target = path.join(root, file);
        return fs
          .makeDirectory(path.dirname(target), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(target, text)));
      },
      { concurrency: 1 },
    );
    yield* run("git", ["init", "-q"], { cwd: root });
    return root;
  }).pipe(Effect.orDie);

const checkOf = (
  root: string,
  settings: Settings,
  given: readonly string[] = [],
): ReturnType<(typeof notes)["check"]> =>
  notes.check({ key: "notes", root, configFiles: [], settings, arguments: given });

const waysOf = (
  root: string,
  settings: Settings,
): Readonly<Record<string, Effect.Effect<unknown, ToolError, ToolServices>>> => ({
  check: checkOf(root, settings),
  "check of one path": checkOf(root, settings, ["a.md"]),
  plan: notes.plan({ root, settings, files: ["a.md"] }),
  resolve: notes.resolve({ root, settings, file: "a.md" }),
});

const refusalsOf = (
  root: string,
  settings: Settings,
): Effect.Effect<readonly (readonly [string, string])[], never, ToolServices> =>
  Effect.forEach(
    Rec.toEntries(waysOf(root, settings)),
    ([way, asked]) =>
      asked.pipe(
        Effect.match({
          onFailure: ({ message }) => [way, message] as const,
          onSuccess: () => [way, "accepted"] as const,
        }),
      ),
    { concurrency: 1 },
  );

const inEveryWay = (told: string): readonly (readonly [string, string])[] => [
  ["check", told],
  ["check of one path", told],
  ["plan", told],
  ["resolve", told],
];

/** @hime5 vpa-lintframe.test.prepare.accepted */
const ACCEPTED: Readonly<Record<string, Settings>> = {
  "the same plugin in two layers": { extends: [PLAIN, { extends: [PLAIN] }], ...PLAIN },
};

layer(fixtureLayer)("settings that cannot do what they say", (it) => {
  it.effect.each(REFUSED)(
    "are refused by check, plan and resolve: $name",
    ({ settings, message }) =>
      Effect.gen(function* refuse() {
        const root = yield* repository();
        const refusals = yield* refusalsOf(root, settings);
        deepStrictEqual(refusals, inEveryWay(Arr.join(message, "\n")));
      }).pipe(Effect.scoped),
  );

  it.effect.each(
    pipe(
      Rec.toEntries(ACCEPTED),
      Arr.map(([name, settings]) => ({ name, settings })),
    ),
  )("do not include $name", ({ settings }) =>
    Effect.gen(function* accept() {
      const root = yield* repository();
      const refusals = yield* refusalsOf(root, settings);
      deepStrictEqual(refusals, inEveryWay("accepted"));
    }).pipe(Effect.scoped),
  );
});

layer(fixtureLayer)("the own settings of a linter", (it) => {
  it.effect("add up over the layers as the linter says, for check and for plan", () =>
    Effect.gen(function* joined() {
      const root = yield* repository();
      const settings: Settings = {
        extends: [{ secrets: ["one"], tool: "left" }],
        ...PLAIN,
        secrets: ["two"],
        tool: "right",
      };
      yield* Ref.set(received, []);
      yield* checkOf(root, settings).pipe(Effect.orDie);
      const planned = yield* notes.plan({ root, settings, files: ["a.md"] }).pipe(Effect.orDie);
      const own = { secrets: ["one", "two"], tool: "right" };
      deepStrictEqual([yield* Ref.get(received), planned.settings], [[own], own]);
    }).pipe(Effect.scoped),
  );
});

layer(fixtureLayer)("a linter of the whole repository", (it) => {
  it.effect("takes no overrides, wherever they are written", () =>
    Effect.gen(function* withoutOverrides() {
      const root = yield* repository();
      const settings: Settings = {
        extends: [{ overrides: [{ files: ["docs/**"], rules: { "notes/plain": "off" } }] }],
        ...PLAIN,
      };
      const error = yield* whole
        .check({ key: "notes", root, configFiles: [], settings, arguments: [] })
        .pipe(Effect.flip, Effect.orDie);
      deepStrictEqual(
        error.message,
        "リポジトリ全体を 1 回で検査するリンターに overrides は書けない\n  vite.config.ts の overrides を消す",
      );
    }).pipe(Effect.scoped),
  );
});
