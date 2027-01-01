import { layer as platformLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { run } from "@r_masseater/node-repo/process";
import { fallow } from "@r_masseater/vpa-fallow";
import { checkTool } from "@r_masseater/vpa/run";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Formatter,
  Option,
  Path,
  Record as Rec,
  Schema,
  String as Str,
  identity,
  pipe,
} from "effect";
import type { Scope } from "effect";

import { composeFrom } from "./compose/index.ts";
import { definePreset } from "./define-preset.ts";
import { BUILT_IN } from "./presets/index.ts";

/** @hime5 vpa-presets.test.repository.package */
const PACKAGE = new URL("../", import.meta.url);

/** @hime5 vpa-presets.test.repository.services */
type FixtureServices =
  | Effect.Services<ReturnType<typeof run>>
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope;

const configText = (settings: object): string =>
  `export default ${Formatter.formatJson(settings)};\n`;

const repositoryWith = (
  files: Readonly<Record<string, string>>,
): Effect.Effect<string, never, FixtureServices> =>
  Effect.gen(function* repository() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-presets-" });
    const own = yield* path.fromFileUrl(PACKAGE);
    yield* fs.symlink(path.join(own, "node_modules"), path.join(root, "node_modules"));
    yield* Effect.forEach(
      Rec.toEntries({ ".gitignore": "node_modules\nignored/\n", ...files }),
      ([file, text]) => {
        const target = path.join(root, file);
        return fs
          .makeDirectory(path.dirname(target), { recursive: true })
          .pipe(Effect.andThen(fs.writeFileString(target, text)));
      },
      { concurrency: 1 },
    );
    yield* run("git", ["init", "-q"], { cwd: root });
    yield* run("git", ["add", "-A"], { cwd: root });
    return root;
  }).pipe(Effect.orDie);

/** @hime5 vpa-presets.test.repository.diagnostic */
const Diagnostic = Schema.Struct({
  code: Schema.String,
  filename: Schema.String,
  help: Schema.optionalKey(Schema.String),
});

/** @hime5 vpa-presets.test.repository.report */
const Report = Schema.fromJsonString(Schema.Struct({ diagnostics: Schema.Array(Diagnostic) }));

const lintedIn = (
  root: string,
  files: readonly string[],
): Effect.Effect<readonly string[], never, FixtureServices> =>
  Effect.gen(function* lint() {
    const printed = yield* run("vp", ["lint", "-f", "json", ...files], { cwd: root }).pipe(
      Effect.catchTag("CommandFailed", ({ output }) => Effect.succeed(output)),
    );
    const { diagnostics } = yield* Schema.decodeEffect(Report)(printed);
    return pipe(
      diagnostics,
      Arr.map(({ code, filename, help = "" }) => `${filename} ${code} ${help}`),
      Arr.dedupe,
      Arr.sortWith(identity, Str.Order),
    );
  }).pipe(Effect.orDie);

/** @hime5 vpa-presets.test.compose-boundary.root */
const ROOT = "vite.config.ts";

/** @hime5 vpa-presets.test.presets-boundary.heading */
const HEADING = 2;

/** @hime5 vpa-presets.test.compose-boundary.strict-limit */
const STRICT = 1;

/** @hime5 vpa-presets.test.compose-boundary.script-limit */
const IN_SCRIPTS = 2;

/** @hime5 vpa-presets.test.compose-boundary.workspace-limit */
const IN_WORKSPACE = 3;

/** @hime5 vpa-presets.test.compose-boundary.reason */
const REASON = "tar は effect で読む";

/** @hime5 vpa-presets.test.compose-boundary.catalog */
const CATALOG = {
  strict: definePreset({
    reason: "strict",
    parts: {
      lint: {
        plugins: ["eslint"],
        rules: { "eslint/no-console": "error", "eslint/max-lines": ["error", { max: STRICT }] },
      },
    },
  }),
  loose: definePreset({
    reason: "loose",
    except: {
      strict: {
        lint: {
          overrides: [
            { files: ["**/*.test.ts"], rules: { "eslint/no-console": "off" } },
            {
              files: ["scripts/**"],
              excludeFiles: ["scripts/keep/**"],
              rules: { "eslint/max-lines": ["error", { max: IN_SCRIPTS }] },
            },
          ],
        },
      },
    },
  }),
  tar: definePreset({ reason: REASON, parts: { fallow: { bannedDependencies: ["tar"] } } }),
  long: definePreset({
    reason: "long",
    except: {
      strict: { lint: { rules: { "eslint/max-lines": ["error", { max: IN_WORKSPACE }] } } },
    },
  }),
  untarred: definePreset({
    reason: "untarred",
    except: { tar: { fallow: { bannedDependencies: ["tar"] } } },
  }),
};

const enabling = (names: readonly string[]): object => ({
  presets: Rec.fromIterableWith(names, (name) => [name, true]),
});

const composedOf = (
  names: readonly string[],
  inWorkspace: string,
): ReturnType<ReturnType<typeof composeFrom>> =>
  composeFrom(CATALOG)(
    [
      { name: ROOT, config: enabling(names) },
      { name: `libs/a/${ROOT}`, directory: "libs/a", config: enabling([inWorkspace]) },
    ],
    Option.none(),
  );

/** @hime5 vpa-presets.test.compose-boundary.text */
const TEXT = "console.log(1);\nconsole.log(2);\nconsole.log(3);\nconsole.log(4);\n";

/** @hime5 vpa-presets.test.compose-boundary.limits */
const LIMITS: Readonly<Record<string, number>> = {
  "a.test.ts": STRICT,
  "a.ts": STRICT,
  "libs/a/a.test.ts": IN_WORKSPACE,
  "libs/a/a.ts": IN_WORKSPACE,
  "libs/b/a.ts": STRICT,
  "scripts/.a.ts": IN_SCRIPTS,
  "scripts/below/a.test.ts": IN_SCRIPTS,
  "scripts/keep/a.ts": STRICT,
};

/** @hime5 vpa-presets.test.compose-boundary.lints-as-asked */
const lintsAsAsked = Effect.gen(function* lints() {
  const settings = yield* composedOf(["strict", "loose"], "long");
  const files = Rec.keys(LIMITS);
  const root = yield* repositoryWith({
    ...Rec.fromIterableWith(files, (file) => [file, TEXT]),
    "package.json": "{}",
    [ROOT]: configText(settings),
  });
  const found = yield* lintedIn(root, files);
  const limited = pipe(
    Rec.toEntries(LIMITS),
    Arr.map(([file, max]) => `${file} eslint(max-lines) Maximum allowed is ${max}.`),
  );
  const printing = pipe(
    files,
    Arr.filter((file) => !Str.includes(".test.")(file)),
    Arr.map((file) => `${file} eslint(no-console) Delete this console statement.`),
  );
  deepStrictEqual(found, Arr.sortWith([...limited, ...printing], identity, Str.Order));
});

const manifestWith = (fields: object): string =>
  Formatter.formatJson({
    type: "module",
    main: "src/index.ts",
    dependencies: { tar: "1.0.0" },
    ...fields,
  });

/** @hime5 vpa-presets.test.compose-boundary.bans-dependencies */
const bansDependencies = Effect.gen(function* bans() {
  const settings = yield* composedOf(["tar"], "untarred");
  const root = yield* repositoryWith({
    [ROOT]: configText(settings),
    "package.json": manifestWith({ name: "root", workspaces: ["libs/*"] }),
    "src/index.ts": 'export const used = "root";\n',
    "libs/a/package.json": manifestWith({ name: "a" }),
    "libs/a/src/index.ts": 'export const used = "a";\n',
    "libs/b/package.json": manifestWith({ name: "b" }),
    "libs/b/src/index.ts": 'export const used = "b";\n',
  });
  const { findings } = yield* checkTool(fallow(), root);
  const told = pipe(
    findings,
    Arr.filter(({ rule }) => rule === "fallow/policy-violation"),
    Arr.map(({ file, message }) => ({ file, isExplained: Str.includes(REASON)(message) })),
    Arr.sortWith(({ file }) => file, Str.Order),
  );
  deepStrictEqual(told, [
    { file: "libs/b/package.json", isExplained: true },
    { file: "package.json", isExplained: true },
  ]);
});

const refusalOf = (sources: Parameters<ReturnType<typeof composeFrom>>[0]): Effect.Effect<string> =>
  composeFrom(BUILT_IN)(sources, Option.none()).pipe(
    Effect.match({
      onFailure: ({ message }) => pipe(Str.split(message, "\n"), Arr.drop(HEADING), Arr.join("\n")),
      onSuccess: () => "composes",
    }),
  );

const formatting = (stagedMemory: string): object => ({ presets: { "vp-fmt": { stagedMemory } } });

/** @hime5 vpa-presets.test.presets-boundary.refuses-split-choices */
const refusesSplitChoices = Effect.gen(function* refuses() {
  const shared = { name: "msch", isDistributor: true, config: formatting("4GiB") };
  const told = yield* Effect.forEach(
    [formatting("4GiB"), { presets: { "vp-fmt": true } }],
    (config) => refusalOf([shared, { name: ROOT, config }]),
    { concurrency: 1 },
  );
  deepStrictEqual(told, [
    "composes",
    `1. presets › vp-fmt の引数が食い違う
   msch は {"stagedMemory":"4GiB"}
   vite.config.ts は true
   どちらかを消すか、同じにする
`,
  ]);
});

/** @hime5 vpa-presets.test.presets-boundary.limits-go-takes */
const LIMITS_OF_GO = {
  "4GiB": true,
  "1.5GiB": false,
  "-1GiB": false,
  "1e3MiB": false,
  "0GiB": false,
};

/** @hime5 vpa-presets.test.presets-boundary.takes-limits-of-go */
const takesLimitsOfGo = Effect.gen(function* takes() {
  const told = yield* Effect.forEach(
    Rec.keys(LIMITS_OF_GO),
    (limit) => refusalOf([{ name: ROOT, config: formatting(limit) }]),
    { concurrency: 1 },
  );
  deepStrictEqual(
    pipe(
      told,
      Arr.map((text) => text === "composes"),
    ),
    Rec.values(LIMITS_OF_GO),
  );
});

/** @hime5 vpa-presets.test.presets-boundary.directories */
const DIRECTORIES = {
  "": true,
  "libs/a": true,
  ".": false,
  "./libs/a": false,
  "libs/a/": false,
  "apps/[id]": false,
};

/** @hime5 vpa-presets.test.presets-boundary.refuses-directories */
const refusesDirectories = Effect.gen(function* refuses() {
  const told = yield* Effect.forEach(
    Rec.keys(DIRECTORIES),
    (directory) => refusalOf([{ name: ROOT, directory, config: {} }]),
    { concurrency: 1 },
  );
  deepStrictEqual(
    pipe(
      told,
      Arr.map((text) => text === "composes"),
    ),
    Rec.values(DIRECTORIES),
  );
});

/** @hime5 vpa-presets.test.presets-boundary.entry */
const ENTRY = "src/index.ts";

/** @hime5 vpa-presets.test.presets-boundary.taken-by-the-tools */
const takenByTheTools = Effect.gen(function* taken() {
  const names = Rec.keys(BUILT_IN);
  const presets = Rec.fromIterableWith(names, (name) => [name, true]);
  const settings = yield* composeFrom(BUILT_IN)(
    [{ name: ROOT, config: { presets } }],
    Option.none(),
  );
  const root = yield* repositoryWith({
    [ROOT]: configText(settings),
    "package.json": '{ "name": "root", "type": "module", "main": "src/index.ts" }\n',
    [ENTRY]: 'export const used = "root";\n',
  });
  yield* lintedIn(root, [ENTRY]);
  yield* run("vp", ["fmt", "--check", ENTRY], { cwd: root });
  const { findings } = yield* checkTool(fallow(), root);
  const warnings = pipe(
    findings,
    Arr.filter(({ rule }) => rule === "warning"),
  );
  deepStrictEqual(warnings, []);
});

layer(platformLayer)("the composed settings", (it) => {
  it.effect("let Oxlint report in each file what the presets ask for there", () =>
    lintsAsAsked.pipe(Effect.scoped),
  );

  it.effect("let fallow report a banned dependency wherever no preset excepts it", () =>
    bansDependencies.pipe(Effect.scoped),
  );

  it.effect("are taken by Oxlint, Oxfmt and fallow when all presets are on", () =>
    takenByTheTools.pipe(Effect.scoped),
  );
});

layer(platformLayer)("what cannot be composed", (it) => {
  it.effect(
    "is one preset with two different choices for the same files",
    () => refusesSplitChoices,
  );

  it.effect("is a memory limit that Go does not read", () => takesLimitsOfGo);

  it.effect("is a directory that is no plain path from the root", () => refusesDirectories);
});
