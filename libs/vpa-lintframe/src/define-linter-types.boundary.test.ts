import { layer as platformLayer } from "@effect/platform-node/NodeServices";
import { layer } from "@effect/vitest";
import { deepStrictEqual } from "@effect/vitest/utils";
import { run } from "@r_masseater/node-repo/process";
import { groupOf } from "@r_masseater/quinvaro";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Path,
  Record as Rec,
  String as Str,
  pipe,
} from "effect";
import type { Scope } from "effect";

import type { defineLinter } from "./define-linter.ts";

type ToolServices = Effect.Services<ReturnType<ReturnType<typeof defineLinter>["check"]>>;

/** @hime5 vpa-lintframe.test.define-linter-types.package */
const PACKAGE = new URL("../", import.meta.url);

const linterText = (merge: string): string => `
export const linter = defineLinter({
  files: ["**/*.md"],
  scope: "file",
  settings: Schema.Struct({
    allowed: Schema.optionalKey(Schema.Array(Schema.String)),
    isStrict: Schema.optionalKey(Schema.Boolean),
  }),
  merge: ${merge},
  lint: () => Effect.succeed({ findings: [] }),
});
`;

const ruleText = (wordFrom: string): string => `
type RuleMeta = Parameters<ReturnType<typeof defineLinter>["defineRule"]>[0];
type OptionFields = NonNullable<RuleMeta["options"]>["fields"];
interface RuleOf<Options> extends RuleMeta {
  readonly wordFrom: (options: Options) => string;
}
type WordRule = RuleOf<never>;
interface TypedRule<Fields extends OptionFields> extends RuleOf<Schema.Struct.Type<Fields>> {
  readonly options?: Schema.Struct<Fields>;
}
const defineRule = <Fields extends OptionFields>(rule: TypedRule<Fields>): WordRule => rule;
export const words = defineLinter({
  files: ["**/*.md"],
  scope: "file",
  settings: Schema.Struct({}),
  lint: () => Effect.succeed({ findings: [] }),
});
export const rule = defineRule({
  meta: { description: "Leaves no TODO" },
  options: Schema.Struct({ word: Schema.String }),
  wordFrom: ${wordFrom},
});
`;

/** @hime5 vpa-lintframe.test.define-linter-types.texts */
const TEXTS = {
  "two-functions": linterText(
    "{ allowed: (lower, upper) => [...lower, ...upper], isStrict: (lower, upper) => lower || upper }",
  ),
  "a-field-that-the-linter-has-not": linterText("{ allowd: () => [] }"),
  "a-result-of-another-type": linterText("{ allowed: (lower, upper) => lower.length }"),
  "a-value-of-another-type": linterText("{ isStrict: (lower: string) => true }"),
  "a-declared-option": ruleText("({ word }) => word"),
  "an-option-that-is-not-declared": ruleText("({ wrod }) => wrod"),
  "an-option-of-another-type": ruleText("({ word }) => word.length"),
};

/** @hime5 vpa-lintframe.test.define-linter-types.errors */
const ERRORS = {
  "two-functions": [],
  "a-field-that-the-linter-has-not": ["TS2561"],
  "a-result-of-another-type": ["TS2322"],
  "a-value-of-another-type": ["TS2322"],
  "a-declared-option": [],
  "an-option-that-is-not-declared": ["TS2339"],
  "an-option-of-another-type": ["TS2322"],
};

/** @hime5 vpa-lintframe.test.define-linter-types.error-line */
const ERROR_LINE = /(?<name>[a-z-]+)\.ts\(\d+,\d+\): error (?<code>TS\d+):/u;

/** @hime5 vpa-lintframe.test.define-linter-types.check-types */
const CHECK_TYPES = [
  "exec",
  "tsc",
  "--ignoreConfig",
  "--noEmit",
  "--pretty",
  "false",
  "--strict",
  "--skipLibCheck",
  "--allowImportingTsExtensions",
  "--resolveJsonModule",
  "--module",
  "ESNext",
  "--moduleResolution",
  "bundler",
  "--types",
  "node",
];

const codesIn = (output: string, name: string): readonly string[] =>
  pipe(
    Str.split(output, "\n"),
    Arr.map((line) => Str.match(ERROR_LINE)(line)),
    Arr.getSomes,
    Arr.filter((match) => Option.contains(groupOf("name")(match), name)),
    Arr.map(groupOf("code")),
    Arr.getSomes,
  );

/** @hime5 vpa-lintframe.test.define-linter-types.checked */
const checked: Effect.Effect<
  Readonly<Record<string, readonly string[]>>,
  never,
  Scope.Scope | ToolServices
> = Effect.gen(function* check() {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const cwd = yield* path.fromFileUrl(PACKAGE);
  const root = yield* fs.makeTempDirectoryScoped({ prefix: "vpa-lintframe-types-" });
  yield* fs.symlink(path.join(cwd, "node_modules"), path.join(root, "node_modules"));
  const imports = `import { Effect, Schema } from "effect";
import { defineLinter } from "${path.join(cwd, "src", "index.ts")}";
`;
  const files = yield* Effect.forEach(
    Rec.toEntries(TEXTS),
    ([name, text]) => {
      const file = path.join(root, `${name}.ts`);
      return Effect.as(fs.writeFileString(file, `${imports}${text}`), file);
    },
    { concurrency: 1 },
  );
  const output = yield* run("vp", [...CHECK_TYPES, ...files], { cwd }).pipe(
    Effect.catchTag("CommandFailed", ({ output: printed }) => Effect.succeed(printed)),
  );
  return pipe(
    TEXTS,
    Rec.map((_text, name) => codesIn(output, name)),
  );
}).pipe(Effect.orDie);

layer(platformLayer)("the types of defineLinter", (it) => {
  it.effect("refuse a merge or a rule that does not fit the declared schemas", () =>
    Effect.gen(function* fits() {
      const errors = yield* checked;
      deepStrictEqual(errors, ERRORS);
    }).pipe(Effect.scoped),
  );
});
