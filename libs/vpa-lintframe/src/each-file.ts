import { toolFailed } from "@r_masseater/vpa";
import type { mergeOutcomes, installAll, defineTool } from "@r_masseater/vpa";
import { Array as Arr, Effect, FileSystem, Option, Path, Predicate, Schema, pipe } from "effect";

import manifest from "#package.json" with { type: "json" };

import type { ActiveRule } from "./active.ts";
import { addonIdentities } from "./addon/index.ts";
import { openCache, recalled, remember } from "./cache.ts";
import type { Cache, FileKey } from "./cache.ts";
import type { FileCheck } from "./file-check.ts";
import { grouped } from "./group.ts";
import type { Planned } from "./group.ts";
import type { NativeRule } from "./native-rule.ts";

type Finding = ReturnType<typeof mergeOutcomes>["findings"][number];

type ToolError = Effect.Error<typeof installAll>;

type ToolServices = Effect.Services<
  ReturnType<NonNullable<Parameters<typeof defineTool>[0]["check"]>>
>;

/** @hime5 vpa-lintframe.each-file.json */
const JsonSchema = Schema.fromJsonString(Schema.Unknown);

interface Recall<Rule> {
  readonly planned: Planned<Rule>;
  readonly key: FileKey;
  readonly cached: Option.Option<readonly Finding[]>;
}

const cacheable = ({ rule }: ActiveRule<unknown>): boolean =>
  !(
    Predicate.hasProperty(rule, "meta") &&
    Predicate.hasProperty(rule.meta, "readsOtherFiles") &&
    rule.meta.readsOtherFiles === true
  );

const encoded = (value: unknown): Effect.Effect<string, ToolError> =>
  Schema.encodeUnknownEffect(JsonSchema)(value).pipe(Effect.mapError(toolFailed("cache")));

const rulesKey = (rules: readonly ActiveRule<unknown>[]): Effect.Effect<string, ToolError> =>
  encoded(
    pipe(
      rules,
      Arr.filter(cacheable),
      Arr.map(({ id, options }) => [id, options]),
    ),
  );

const recallOf =
  <Rule>(cache: Cache, root: string) =>
  (
    planned: Planned<Rule>,
  ): Effect.Effect<Recall<Rule>, ToolError, FileSystem.FileSystem | Path.Path> =>
    Effect.gen(function* recall() {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const text = yield* fs
        .readFileString(path.join(root, planned.path))
        .pipe(Effect.orElseSucceed(() => ""));
      const rules = yield* rulesKey(planned.rules);
      const key: FileKey = { path: planned.path, text, rules };
      const cached = yield* recalled(cache)(key);
      return { planned, key, cached };
    });

const remaining = <Rule>({ planned, cached }: Recall<Rule>): Planned<Rule> =>
  Option.match(cached, {
    onNone: () => planned,
    onSome: () => ({
      path: planned.path,
      rules: pipe(planned.rules, Arr.filter(Predicate.not(cacheable))),
    }),
  });

const storeNew =
  <Rule>(cache: Cache, findings: readonly Finding[]) =>
  (recall: Recall<Rule>): Effect.Effect<void, ToolError, FileSystem.FileSystem | Path.Path> => {
    const ids = pipe(
      recall.planned.rules,
      Arr.filter(cacheable),
      Arr.map(({ id }) => id),
    );
    const own = pipe(
      findings,
      Arr.filter(
        (finding) => finding.file === recall.planned.path && Arr.contains(ids, finding.rule),
      ),
    );
    return remember(cache)({ file: recall.key, findings: own }).pipe(
      Effect.when(Effect.sync(() => Option.isNone(recall.cached))),
      Effect.asVoid,
    );
  };

/** @internal */
export const checkEachFile = <Rule, Own>(
  check: FileCheck<Rule, Own>,
  planned: readonly Planned<Rule | NativeRule>[],
): Effect.Effect<readonly Finding[], ToolError, ToolServices> =>
  Effect.gen(function* eachFile() {
    const { context, prepared } = check;
    const identities = yield* addonIdentities(prepared.plugins);
    const own = yield* encoded(prepared.folded.own);
    const cache = yield* openCache({
      root: context.root,
      key: context.key,
      parts: [manifest.version, own, ...identities],
      configFiles: context.configFiles,
    });
    const recalls = yield* Effect.forEach(planned, recallOf(cache, context.root), {
      concurrency: "unbounded",
    });
    const groups = grouped(pipe(recalls, Arr.map(remaining)));
    const found = yield* Arr.match(groups, {
      onEmpty: () => Effect.succeed<readonly Finding[]>([]),
      onNonEmpty: (all) =>
        check.lint({ root: context.root, groups: all, settings: prepared.folded.own }),
    });
    yield* Effect.forEach(recalls, storeNew(cache, found), {
      concurrency: "unbounded",
      discard: true,
    });
    const recalledFindings = pipe(
      recalls,
      Arr.flatMap(({ cached }) => Option.getOrElse(cached, (): readonly Finding[] => [])),
    );
    return [...recalledFindings, ...found];
  });
