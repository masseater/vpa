import { toolFailed } from "@r_masseater/vpa";
import type { Finding, ToolError, ToolServices } from "@r_masseater/vpa";
import { defineLinter } from "@r_masseater/vpa-lintframe";
import type {
  ActiveRule,
  LintCall,
  LintGroup,
  NativeRule,
  RuleMeta,
  RuleOptions,
} from "@r_masseater/vpa-lintframe";
import { checkNative, encodeInput, isNativeRule } from "@r_masseater/vpa-lintframe/addon";
import {
  Array as Arr,
  Effect,
  FileSystem,
  Option,
  Path,
  Schema,
  String as Str,
  pipe,
} from "effect";

import { listDependencies } from "./list-dependencies.ts";
import type { Dependency } from "./read.ts";

/** @hime5 ostrevan.linter.rule-finding */
export type RuleFinding = Omit<Finding, "rule">;

/** @hime5 ostrevan.linter.rule-input */
export interface RuleInput {
  readonly dependencies: readonly Dependency[];
  readonly options: RuleOptions;
  readonly optionsOf: (rule: string) => Option.Option<RuleOptions>;
}

/** @hime5 ostrevan.linter.dependency-rule */
export interface DependencyRule extends RuleMeta {
  readonly check: (input: RuleInput) => Effect.Effect<readonly RuleFinding[], Schema.SchemaError>;
}

/** @hime5 ostrevan.linter.own */
const OwnSchema = Schema.Struct({});

/** @hime5 ostrevan.linter.own-settings */
type Own = typeof OwnSchema.Type;

/** @hime5 ostrevan.linter.any-rule */
type AnyRule = DependencyRule | NativeRule;

/** @hime5 ostrevan.linter.rule-separator */
const RULE_SEPARATOR = "/";

const pluginOf = (id: string): string => pipe(Str.split(RULE_SEPARATOR)(id), Arr.headNonEmpty);

const optionsIn =
  (group: LintGroup<AnyRule>, active: ActiveRule<AnyRule>) =>
  (rule: string): Option.Option<RuleOptions> =>
    pipe(
      group.rules,
      Arr.findFirst(({ id }) => id === `${pluginOf(active.id)}${RULE_SEPARATOR}${rule}`),
      Option.map(({ options }) => options),
    );

const isNative = (active: ActiveRule<AnyRule>): active is ActiveRule<NativeRule> =>
  isNativeRule(active.rule);

const isOwn = (active: ActiveRule<AnyRule>): active is ActiveRule<DependencyRule> =>
  !isNativeRule(active.rule);

const ownFindings =
  (group: LintGroup<AnyRule>, dependencies: readonly Dependency[]) =>
  (active: ActiveRule<DependencyRule>): Effect.Effect<readonly Finding[], ToolError> =>
    active.rule
      .check({ dependencies, options: active.options, optionsOf: optionsIn(group, active) })
      .pipe(
        Effect.mapBoth({
          onFailure: toolFailed(active.id),
          onSuccess: (found) =>
            pipe(
              found,
              Arr.map((finding): Finding => ({ ...finding, rule: active.id })),
            ),
        }),
      );

/** @hime5 ostrevan.linter.read-file */
interface ReadFile {
  readonly path: string;
  readonly text: string;
}

const readFiles = (
  root: string,
  files: readonly string[],
): Effect.Effect<readonly ReadFile[], ToolError, ToolServices> =>
  Effect.gen(function* read() {
    const fs = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    return yield* Effect.forEach(
      files,
      (file) =>
        fs.readFileString(path.join(root, file)).pipe(Effect.map((text) => ({ path: file, text }))),
      { concurrency: "unbounded" },
    ).pipe(Effect.orDie);
  });

const nativeFindings = (
  call: LintCall<AnyRule, Own>,
  group: LintGroup<AnyRule>,
  read: { readonly dependencies: readonly Dependency[] },
): Effect.Effect<readonly Finding[], ToolError, ToolServices> => {
  const natives = pipe(group.rules, Arr.filter(isNative));
  if (Arr.isReadonlyArrayEmpty(natives)) {
    return Effect.succeed([]);
  }
  return readFiles(call.root, group.files).pipe(
    Effect.flatMap((files) => encodeInput({ root: call.root, files, read })),
    Effect.flatMap((input) => Effect.forEach(natives, checkNative(input), { concurrency: 1 })),
    Effect.map(Arr.flatten),
  );
};

const lintGroup =
  (call: LintCall<AnyRule, Own>) =>
  (group: LintGroup<AnyRule>): Effect.Effect<readonly Finding[], ToolError, ToolServices> =>
    Effect.gen(function* lintDependencies() {
      const read = yield* listDependencies(call.root);
      const own = yield* Effect.forEach(
        pipe(group.rules, Arr.filter(isOwn)),
        ownFindings(group, read.dependencies),
        { concurrency: 1 },
      );
      const native = yield* nativeFindings(call, group, read);
      return [...Arr.flatten(own), ...native];
    });

const lint = (
  call: LintCall<AnyRule, Own>,
): Effect.Effect<readonly Finding[], ToolError, ToolServices> =>
  Effect.forEach(call.groups, lintGroup(call), { concurrency: 1 }).pipe(Effect.map(Arr.flatten));

/**
 * @hime5 ostrevan.linter.linter
 * @internal
 */
export const linter = defineLinter<DependencyRule, typeof OwnSchema.fields>({
  files: ["**/package.json", "pnpm-workspace.yaml"],
  scope: "repository",
  settings: OwnSchema,
  lint,
});
