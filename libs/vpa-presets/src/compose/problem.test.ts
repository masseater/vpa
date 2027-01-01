import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import {
  Array as Arr,
  Effect,
  Number as Num,
  Option,
  Predicate,
  Record as Rec,
  Schema,
  pipe,
} from "effect";

import { definePreset } from "#/define-preset.ts";

import { composeFrom } from "./compose.ts";

/** @hime5 vpa-presets.test.problem.body */
interface Body {
  readonly reason: string;
  readonly parts?: object;
  readonly except?: Readonly<Record<string, object>>;
}

/** @hime5 vpa-presets.test.problem.bodies */
type Bodies = Readonly<Record<string, Body>>;

/** @hime5 vpa-presets.test.problem.written */
interface Written {
  readonly direct?: object;
  readonly except?: Readonly<Record<string, object>>;
  readonly local?: Bodies;
  readonly presets?: object;
}

/** @hime5 vpa-presets.test.problem.example */
interface Example {
  readonly presets: Bodies;
  readonly spare?: Bodies;
  readonly root?: Written;
  readonly workspace?: Written;
  readonly settings?: object;
  readonly told?: readonly (readonly string[])[];
}

/** @hime5 vpa-presets.test.problem.plan */
interface Plan {
  readonly name: string;
}

/** @hime5 vpa-presets.test.problem.checkpoint */
const COMPOSED = "composed";

/** @hime5 vpa-presets.test.problem.config */
const CONFIG = "vite.config.ts";

/** @hime5 vpa-presets.test.problem.workspace-config */
const WORKSPACE_CONFIG = `libs/a/${CONFIG}`;

/** @hime5 vpa-presets.test.problem.off-level */
const OFF_LEVEL = 0;

/** @hime5 vpa-presets.test.problem.limit */
const LIMIT = 300;

/** @hime5 vpa-presets.test.problem.raised-limit */
const RAISED = 500;

/** @hime5 vpa-presets.test.problem.lowered-limit */
const LOWERED = 400;

/** @hime5 vpa-presets.test.problem.rule */
const RULE = "eslint/max-lines";

/** @hime5 vpa-presets.test.problem.own-reason */
const OWN_REASON = "ここだけの決めごと";

/** @hime5 vpa-presets.test.problem.own-name */
const OWN = "local/own";

/** @hime5 vpa-presets.test.problem.plugin */
const PLUGIN = { name: "own", specifier: "./own.ts" };

/** @hime5 vpa-presets.test.problem.effect */
const EFFECT = {
  reason: "失敗を Effect で扱う",
  parts: {
    lint: { plugins: ["eslint", "import"], rules: { "eslint/no-console": "error" } },
    fallow: { bannedDependencies: ["zod", "yup"] },
  },
};

/** @hime5 vpa-presets.test.problem.csv */
const CSV = {
  reason: "CSV は papaparse で読む",
  parts: { fallow: { bannedDependencies: ["zod"] }, lint: { plugins: ["import"] } },
};

/** @hime5 vpa-presets.test.problem.unused */
const UNUSED = {
  reason: "使わない物を残さない",
  parts: {
    fallow: { production: true, rules: { "unused-exports": "error" }, ignoreDependencies: [] },
  },
};

/** @hime5 vpa-presets.test.problem.podman */
const PODMAN = {
  reason: "コンテナは podman で動かす",
  parts: { bannedFiles: { files: ["**/Dockerfile"], excludeFiles: ["images/**"] } },
};

const limiting = (max: number): object => ({ [RULE]: ["error", { max }] });

/** @hime5 vpa-presets.test.problem.short */
const SHORT = {
  reason: "長くしない",
  parts: { lint: { plugins: ["eslint"], rules: limiting(LIMIT) } },
};

/** @hime5 vpa-presets.test.problem.tests */
const TESTS = ["**/*.test.ts"];

/** @hime5 vpa-presets.test.problem.long-tests */
const LONG_TESTS = {
  reason: "テストは長くてよい",
  parts: { lint: { overrides: [{ files: TESTS, rules: { [RULE]: "off" } }] } },
};

/** @hime5 vpa-presets.test.problem.forks */
const FORKS = { reason: "テストを分ける", parts: { test: { pool: "forks" } } };

/** @hime5 vpa-presets.test.problem.threads */
const THREADS = { reason: "テストを速くする", parts: { test: { pool: "threads" } } };

/** @hime5 vpa-presets.test.problem.prose */
const PROSE = {
  reason: "文章を読みやすくする",
  parts: {
    y8: {
      rules: { "md/one": ["error", { min: 3 }], "md/two": "error" },
      tables: ["words.json"],
      plugins: { md: { module: "./md.ts" } },
    },
  },
};

/** @hime5 vpa-presets.test.problem.unread */
const UNREAD = { ignores: ["**/dist/**"] };

const own = (parts: object): Bodies => ({ [OWN]: { reason: OWN_REASON, parts } });

const banning = (...names: readonly string[]): object => ({
  fallow: { bannedDependencies: names },
});

const banOf = (voices: string, askers: string): string =>
  `${voices}。残すなら、${CONFIG} の presets › except › ${askers} に理由を付けて書く`;

/** @hime5 vpa-presets.test.problem.unify */
const UNIFY = "1 つに揃える。プリセット同士なら、勝たせる側の except に相手を書く";

/** @hime5 vpa-presets.test.problem.nothing-changes */
const NOTHING_CHANGES = "空か、もう同じ値に決まっているか、相手が求めていない。";

/** @hime5 vpa-presets.test.problem.glob-advice */
const GLOB_ADVICE = "`/` を入れ、記号は `*`、`**`、`{a,b}` だけで書く";

/** @hime5 vpa-presets.test.problem.many-stars */
const MANY_STARS = ["**/*a*b*c*d*e*f*g*h*i*j*k*/**/*l*m*n*o*p*q*r*/**/*s*t*u*v*w*x*y*z*"];

/** @hime5 vpa-presets.test.problem.other-stars */
const OTHER_STARS = ["**/*z*y*x*w*v*u*t*s*/**/*r*q*p*o*n*m*l*/**/*k*j*i*h*g*f*e*d*c*b*a*"];

/** @hime5 vpa-presets.test.problem.settings */
const SETTINGS: Readonly<Record<string, Example>> = {
  "lists and bans of two presets": {
    presets: { csv: CSV, effect: EFFECT },
    root: { direct: { run: { cache: true } } },
    settings: {
      lint: { plugins: ["import", "eslint"], rules: { "eslint/no-console": "error" } },
      fallow: {
        bannedDependencies: {
          zod: {
            reason: banOf(
              "csv「CSV は papaparse で読む」、effect「失敗を Effect で扱う」",
              "csv、effect",
            ),
            exclude: [],
          },
          yup: { reason: banOf("effect「失敗を Effect で扱う」", "effect"), exclude: [] },
        },
      },
      run: { cache: true },
    },
  },
  "bans that the repository lifts, everywhere and in a workspace": {
    presets: { csv: CSV, effect: EFFECT },
    root: {
      local: own(banning("left-pad")),
      except: { csv: banning("zod"), effect: banning("zod") },
    },
    workspace: { except: { effect: banning("yup"), [OWN]: banning("left-pad") } },
    settings: {
      lint: { plugins: ["import", "eslint"], rules: { "eslint/no-console": "error" } },
      fallow: {
        bannedDependencies: {
          yup: {
            reason: banOf("effect「失敗を Effect で扱う」", "effect"),
            exclude: ["libs/a/**"],
          },
          "left-pad": { reason: banOf(`${OWN}「${OWN_REASON}」`, OWN), exclude: ["libs/a/**"] },
        },
      },
    },
  },
  "banned files, an exception of a preset and a ban of a workspace": {
    presets: {
      podman: PODMAN,
      devcontainer: {
        reason: "開発用の像は要る",
        except: { podman: { bannedFiles: { files: [".devcontainer/Dockerfile"] } } },
      },
    },
    workspace: { local: own({ bannedFiles: { files: ["src/**/*.js"] } }) },
    settings: {
      bannedFiles: [
        {
          preset: "podman",
          reason: "コンテナは podman で動かす",
          files: ["**/Dockerfile"],
          excludeFiles: ["images/**", ".devcontainer/Dockerfile"],
        },
        { preset: OWN, reason: OWN_REASON, files: ["libs/a/src/**/*.js"], excludeFiles: [] },
      ],
    },
  },
  "a dependency that a workspace uses unseen": {
    presets: { unused: UNUSED },
    workspace: { except: { unused: { fallow: { ignoreDependencies: ["miniflare"] } } } },
    settings: { fallow: { ...UNUSED.parts.fallow, ignoreDependencies: ["miniflare"] } },
  },
  "files that a preset takes out for every other": {
    presets: {
      effect: { reason: EFFECT.reason, parts: { lint: EFFECT.parts.lint } },
      generated: {
        reason: "生成したファイルは見ない",
        parts: { lint: { ignorePatterns: ["**/dist/**"] } },
        except: { "*": { lint: { ignorePatterns: ["**/dist/**"] } } },
      },
    },
    settings: { lint: { ...EFFECT.parts.lint, ignorePatterns: ["**/dist/**"] } },
  },
  "a layer of a linter below what the repository changes": {
    presets: { prose: { ...PROSE, parts: { y8: { ...PROSE.parts.y8, ...UNREAD } } } },
    root: { except: { prose: { y8: { rules: { "md/one": ["error", { min: 5 }] } } } } },
    settings: {
      y8: {
        rules: { "md/one": ["error", { min: 5 }] },
        extends: [{ rules: { "md/two": "error" } }, UNREAD],
        tables: ["words.json"],
        plugins: { md: { module: "./md.ts" } },
      },
    },
  },
  "a rule in some files of a workspace": {
    presets: { short: SHORT, tests: { ...LONG_TESTS, except: { short: LONG_TESTS.parts } } },
    workspace: {
      except: {
        short: {
          lint: {
            overrides: [{ files: ["src/**"], excludeFiles: TESTS, rules: limiting(RAISED) }],
          },
        },
      },
    },
    settings: {
      lint: {
        plugins: ["eslint"],
        rules: limiting(LIMIT),
        overrides: [
          { files: TESTS, rules: { [RULE]: "off" } },
          { files: TESTS, rules: { [RULE]: "off" } },
          {
            files: ["libs/a/src/**"],
            excludeFiles: ["libs/a/**/*.test.ts"],
            rules: limiting(RAISED),
          },
        ],
      },
    },
  },
  "an override of a preset that lists no file": {
    presets: {
      short: {
        ...SHORT,
        parts: {
          lint: { ...SHORT.parts.lint, overrides: [{ files: [], rules: { [RULE]: "off" } }] },
        },
      },
    },
    settings: SHORT.parts,
  },
  "a rule for every file in place of all before it": {
    presets: {
      short: { ...SHORT, parts: { lint: { ...SHORT.parts.lint, ...LONG_TESTS.parts.lint } } },
    },
    root: { except: { short: { lint: { rules: limiting(RAISED) } } } },
    settings: { lint: { plugins: ["eslint"], rules: limiting(RAISED) } },
  },
  "a local preset that goes back to what the presets ask for in some files": {
    presets: { short: SHORT },
    root: {
      local: {
        [OWN]: {
          reason: OWN_REASON,
          parts: { lint: { rules: limiting(RAISED) } },
          except: {
            "*": {
              lint: {
                rules: limiting(RAISED),
                overrides: [{ files: TESTS, rules: limiting(LIMIT) }],
              },
            },
          },
        },
      },
    },
    settings: {
      lint: {
        plugins: ["eslint"],
        rules: limiting(RAISED),
        overrides: [{ files: TESTS, rules: limiting(LIMIT) }],
      },
    },
  },
  "names, objects and plugins": {
    presets: {
      commits: {
        reason: "コミットの書き方を揃える",
        parts: {
          commitlint: { extends: ["conventional", { rules: { "type-enum": [OFF_LEVEL] } }] },
        },
      },
      own: {
        reason: "自分の規則",
        parts: { lint: { jsPlugins: [PLUGIN], rules: { "own/rule": "error" } } },
        except: { absent: { lint: { rules: { "own/other": "off" } } } },
      },
      same: { reason: "同じ規則", parts: { lint: { jsPlugins: [PLUGIN] } } },
    },
    settings: {
      commitlint: { extends: ["conventional"], rules: { "type-enum": [OFF_LEVEL] } },
      lint: { jsPlugins: [PLUGIN], rules: { "own/rule": "error" } },
    },
  },
  "a preset for every workspace, in one workspace again": {
    presets: { forks: FORKS },
    workspace: { presets: { forks: true } },
    settings: FORKS.parts,
  },
};

/** @hime5 vpa-presets.test.problem.refusals */
const REFUSALS: Readonly<Record<string, Example>> = {
  "two rules for one file": {
    presets: { short: SHORT, tests: LONG_TESTS },
    told: [
      [
        `lint › rules › ${RULE} が食い違う。例: a.test.ts`,
        `["error",{"max":300}] … short「長くしない」が求める`,
        `"off" … tests「テストは長くてよい」が **/*.test.ts に求める`,
        UNIFY,
      ],
    ],
  },
  "two values": {
    presets: { forks: FORKS, threads: THREADS },
    told: [
      [
        "test › pool が食い違う",
        `"forks" … forks「テストを分ける」が求める`,
        `"threads" … threads「テストを速くする」が求める`,
        UNIFY,
      ],
    ],
  },
  "two entries under one name": {
    presets: {
      prose: PROSE,
      other: { reason: "別の文章", parts: { y8: { plugins: { md: { module: "./other.ts" } } } } },
    },
    told: [
      [
        "y8 › plugins › md が食い違う",
        `{"module":"./other.ts"} … other「別の文章」が求める`,
        `{"module":"./md.ts"} … prose「文章を読みやすくする」が求める`,
        UNIFY,
      ],
    ],
  },
  "two exceptions of the repository": {
    presets: { short: SHORT },
    root: { except: { short: { lint: { rules: limiting(RAISED) } } } },
    workspace: {
      except: {
        short: {
          lint: {
            overrides: [{ files: ["src/**"], excludeFiles: TESTS, rules: limiting(LOWERED) }],
          },
        },
      },
    },
    told: [
      [
        `lint › rules › ${RULE} が食い違う。例: libs/a/src/a`,
        `["error",{"max":400}] … ${WORKSPACE_CONFIG} の except › short「移行中」が libs/a/src/**（libs/a/**/*.test.ts を除く）に求める`,
        `["error",{"max":500}] … ${CONFIG} の except › short「移行中」が求める`,
        UNIFY,
      ],
    ],
  },
  "values that change nothing or loosen": {
    presets: { unused: UNUSED },
    root: {
      direct: { fallow: { production: true, rules: { "unused-exports": "warn", cycles: "off" } } },
    },
    told: [
      [
        "fallow › production に、何も変えない行がある",
        `true … ${CONFIG} が求める`,
        `${NOTHING_CHANGES}${CONFIG} の行を消す`,
      ],
      [
        "fallow › rules › cycles は、リポジトリからは緩められない",
        `"off" … ${CONFIG} が求める`,
        "求めるプリセットは無いので、道具の既定を切るか、何も変えないかになる",
        `${CONFIG} の行を消す。変えるなら、プリセットを直す`,
      ],
      [
        "fallow › rules › unused-exports は、リポジトリからは緩められない",
        `"warn" … ${CONFIG} が求める`,
        `"error" … unused「使わない物を残さない」が求める`,
        `${CONFIG} の行を消す。変えるなら、プリセットを直す`,
      ],
    ],
  },
  "a list where two presets write fields": {
    presets: { csv: CSV, effect: EFFECT },
    root: { except: { csv: { fallow: ["zod"] } } },
    told: [
      [
        "fallow は、リポジトリからは緩められない",
        `["zod"] … ${CONFIG} の except › csv「移行中」が求める`,
        `{"bannedDependencies":["zod"]} … csv「CSV は papaparse で読む」が求める`,
        `{"bannedDependencies":["zod","yup"]} … effect「失敗を Effect で扱う」が求める`,
        `${CONFIG} の except › csv「移行中」の行を消す。変えるなら、プリセットを直す`,
      ],
    ],
  },
  "an unseen dependency, a rule and banned files without a reason": {
    presets: { short: SHORT, unused: UNUSED, podman: PODMAN },
    root: {
      direct: {
        fallow: { ignoreDependencies: ["miniflare"] },
        bannedFiles: { files: ["src/**/*.js"] },
      },
    },
    workspace: {
      direct: { lint: { overrides: [{ files: ["src/**"], rules: limiting(RAISED) }] } },
    },
    told: [
      [
        "bannedFiles は、理由を付けて presets に書く",
        `{"files":["src/**/*.js"]} … ${CONFIG} が求める`,
        `${CONFIG} の行を消し、${CONFIG} に次を書く`,
        `  presets: { "local/<名前>": definePreset({"reason":"<理由>","parts":{"bannedFiles":{"files":["src/**/*.js"]}}}) }`,
      ],
      [
        "fallow › ignoreDependencies は、理由を付けて except に書く",
        `["miniflare"] … ${CONFIG} が求める`,
        "[] … unused「使わない物を残さない」が求める",
        `${CONFIG} の行を消し、${CONFIG} に次を書く`,
        `  presets: { except: {"unused":{"<理由>":{"fallow":{"ignoreDependencies":["miniflare"]}}}} }`,
      ],
      [
        `lint › rules › ${RULE} は、理由を付けて except に書く`,
        `["error",{"max":500}] … ${WORKSPACE_CONFIG} が libs/a/src/** に求める`,
        `["error",{"max":300}] … short「長くしない」が求める`,
        `${WORKSPACE_CONFIG} の行を消し、${WORKSPACE_CONFIG} に次を書く`,
        `  presets: { except: {"short":{"<理由>":{"lint":{"overrides":[{"files":["src/**"],"rules":{"${RULE}":["error",{"max":500}]}}]}}}} }`,
      ],
    ],
  },
  "a line of which a later one decides some files": {
    presets: {
      tests: {
        reason: LONG_TESTS.reason,
        parts: {
          lint: { plugins: ["eslint"], overrides: [{ files: TESTS, rules: limiting(RAISED) }] },
        },
      },
    },
    root: {
      direct: {
        lint: { rules: limiting(LOWERED), overrides: [{ files: TESTS, rules: limiting(LIMIT) }] },
      },
    },
    told: [
      [
        `lint › rules › ${RULE} は、理由を付けて except に書く`,
        `["error",{"max":400}] … ${CONFIG} が求める`,
        `["error",{"max":300}] … ${CONFIG} が **/*.test.ts に求める`,
        `["error",{"max":500}] … tests「テストは長くてよい」が **/*.test.ts に求める`,
        `${CONFIG} の行を消し、${CONFIG} に次を書く`,
        `  presets: { except: {"tests":{"<理由>":{"lint":{"rules":{"${RULE}":["error",{"max":400}]},"overrides":[{"files":["**/*.test.ts"],"rules":{"${RULE}":["error",{"max":300}]}}]}}}} }`,
      ],
    ],
  },
  "one of two presets that ban": {
    presets: { csv: CSV, effect: EFFECT },
    workspace: { except: { csv: banning("zod") } },
    told: [
      [
        "fallow › bannedDependencies は、理由を付けて except に書く",
        `["zod"] … ${WORKSPACE_CONFIG} の except › csv「移行中」が libs/a/** に求める`,
        `["zod"] … csv「CSV は papaparse で読む」が求める`,
        `["zod"] … effect「失敗を Effect で扱う」が求める`,
        `${WORKSPACE_CONFIG} の except › csv「移行中」の行を消し、${WORKSPACE_CONFIG} に次を書く`,
        `  presets: { except: {"csv":{"<理由>":{"fallow":{"bannedDependencies":["zod"]}}},"effect":{"<理由>":{"fallow":{"bannedDependencies":["zod"]}}}} }`,
      ],
    ],
  },
  "values for the whole repository in a workspace": {
    presets: {},
    spare: { forks: FORKS },
    workspace: { presets: { forks: true }, direct: { pack: { minify: true } } },
    told: [
      [
        "pack › minify は、リポジトリ全体に効く",
        `true … ${WORKSPACE_CONFIG} が求める`,
        `${WORKSPACE_CONFIG} から消し、ルートの ${CONFIG} に書く`,
      ],
      [
        "test › pool は、リポジトリ全体に効く",
        `"forks" … forks「テストを分ける」が求める`,
        `${WORKSPACE_CONFIG} から消し、ルートの ${CONFIG} に書く`,
      ],
    ],
  },
  "a plugin that only a workspace loads": {
    presets: { short: SHORT },
    workspace: { local: own({ lint: { plugins: ["nextjs"] } }) },
    told: [
      [
        "lint › plugins は、リポジトリ全体に効く",
        `["nextjs"] … ${OWN}「${OWN_REASON}」が求める`,
        `${WORKSPACE_CONFIG} から消し、ルートの ${CONFIG} に書く`,
      ],
    ],
  },
  "a bare error over options": {
    presets: {
      short: SHORT,
      sources: {
        reason: "ソースは既定の長さにする",
        except: {
          short: { lint: { overrides: [{ files: ["src/**"], rules: { [RULE]: "error" } }] } },
        },
      },
    },
    told: [
      [
        `lint › rules › ${RULE} は、オプションを消せない`,
        `["error",{"max":300}] … short「長くしない」が求める`,
        `"error" … sources の except › short「ソースは既定の長さにする」が src/** に求める`,
        "オプションも書く",
      ],
    ],
  },
  "globs with too many ways to meet": {
    presets: {
      short: {
        ...SHORT,
        parts: {
          lint: { plugins: ["eslint"], overrides: [{ files: MANY_STARS, rules: limiting(LIMIT) }] },
        },
      },
      tests: {
        ...LONG_TESTS,
        parts: { lint: { overrides: [{ files: OTHER_STARS, rules: limiting(LIMIT) }] } },
      },
    },
    told: [
      [
        `lint › rules › ${RULE} は、files の組み合わせが多すぎる`,
        `["error",{"max":300}] … short「長くしない」が ${Arr.join(MANY_STARS, "")} に求める`,
        `["error",{"max":300}] … tests「テストは長くてよい」が ${Arr.join(OTHER_STARS, "")} に求める`,
        "`*` を減らす",
      ],
    ],
  },
  "globs and fields that tools read in different ways": {
    presets: { short: SHORT, podman: PODMAN },
    root: {
      local: own({
        bannedFiles: { files: ["Dockerfile"], excludeFiles: ["src/[ab].ts"] },
        y8: { overrides: [{ files: ["docs/**"], excludeFiles: ["docs/old/**"], rules: {} }] },
        lint: { overrides: [{ rules: {} }, { files: ["src/**"], env: { node: true }, rules: {} }] },
      }),
      direct: { lint: { overrides: [{ files: ["*.ts"], rules: limiting(RAISED) }] } },
    },
    told: [
      [`${OWN}「${OWN_REASON}」の bannedFiles の Dockerfile は使えない`, GLOB_ADVICE],
      [`${OWN}「${OWN_REASON}」の bannedFiles の src/[ab].ts は使えない`, GLOB_ADVICE],
      [
        `${OWN}「${OWN_REASON}」の lint の形が合わない`,
        "Missing key",
        '  at ["overrides"][0]["files"]',
        'Unexpected key with value {"node":true}',
        '  at ["overrides"][1]["env"]',
      ],
      [
        `${OWN}「${OWN_REASON}」の y8 › overrides に excludeFiles は書けない`,
        "読むのは lint だけである。除くファイルの値は、後の行に書く",
      ],
      [`${CONFIG} の lint › overrides の *.ts は使えない`, GLOB_ADVICE],
    ],
  },
  "rules whose plugin nothing loads": {
    presets: { short: SHORT },
    root: { local: own({ lint: { rules: { "no-var": "error" } } }) },
    workspace: {
      direct: { lint: { overrides: [{ files: ["src/**"], rules: { "react/keys": "error" } }] } },
    },
    told: [
      [
        "lint › rules › no-var のプラグインを読み込んでいない",
        `${OWN}「${OWN_REASON}」が求める`,
        "「」が plugins にも jsPlugins にも無い。ルールは「eslint/max-lines」の形で書く",
      ],
      [
        "lint › rules › react/keys のプラグインを読み込んでいない",
        `${WORKSPACE_CONFIG} が求める`,
        "「react」が plugins にも jsPlugins にも無い。ルールは「eslint/max-lines」の形で書く",
        `jsPlugins で読むなら、{ name: "react", specifier: "<読み込む場所>" } の形で名前を付ける`,
      ],
    ],
  },
  "names, reasons and arguments": {
    presets: { short: SHORT, forks: FORKS },
    root: {
      local: { "local/mute": { reason: " " } },
      presets: { ghost: true, sized: {}, except: { short: { "": { lint: {} } } } },
    },
    workspace: { presets: { forks: false, sized: { size: "big" } } },
    told: [
      [`${WORKSPACE_CONFIG} の presets › forks の引数が合わない`, "Expected true, got false"],
      [
        `${WORKSPACE_CONFIG} の presets › sized の引数が合わない`,
        'Expected number, got "big"',
        '  at ["size"]',
      ],
      [`${CONFIG} の except › short「<理由>」に理由が無い`, "そう決めた理由を書く"],
      [`${CONFIG} の presets › ghost というプリセットは無い`, "あるのは forks、short、sized"],
      [`${CONFIG} の presets › local/mute に理由が無い`, "そう決めた理由を書く"],
      [`${CONFIG} の presets › sized の引数が合わない`, "Missing key", `  at ["size"]`],
    ],
  },
  "lines that repeat what stands before them": {
    presets: { short: SHORT },
    root: {
      local: own({ lint: { rules: { "eslint/no-var": "error" } } }),
      except: {
        short: {
          lint: {
            rules: limiting(RAISED),
            overrides: [{ files: TESTS, rules: limiting(RAISED) }],
          },
        },
      },
    },
    workspace: { except: { [OWN]: { lint: { rules: { "eslint/no-var": "error" } } } } },
    told: [
      [
        `lint › rules › ${RULE} に、何も変えない行がある`,
        `["error",{"max":500}] … ${CONFIG} の except › short「移行中」が **/*.test.ts に求める`,
        `${NOTHING_CHANGES}${CONFIG} の except › short「移行中」の行を消す`,
      ],
      [
        "lint › rules › eslint/no-var に、何も変えない行がある",
        `"error" … ${WORKSPACE_CONFIG} の except › ${OWN}「移行中」が libs/a/** に求める`,
        `${NOTHING_CHANGES}${WORKSPACE_CONFIG} の except › ${OWN}「移行中」の行を消す`,
      ],
    ],
  },
  "an override of the repository that lists no file": {
    presets: { short: SHORT },
    root: { except: { short: { lint: { overrides: [{ files: [], rules: limiting(RAISED) }] } } } },
    told: [
      [
        `lint › rules › ${RULE} に、何も変えない行がある`,
        `["error",{"max":500}] … ${CONFIG} の except › short「移行中」が [] に求める`,
        `${NOTHING_CHANGES}${CONFIG} の except › short「移行中」の行を消す`,
      ],
    ],
  },
  "an exception from a preset that does not speak of it": {
    presets: { short: SHORT, forks: FORKS },
    root: { except: { forks: { lint: { rules: limiting(RAISED) } } } },
    told: [
      [
        `lint › rules › ${RULE} に、何も変えない行がある`,
        `["error",{"max":500}] … ${CONFIG} の except › forks「移行中」が求める`,
        `${NOTHING_CHANGES}${CONFIG} の except › forks「移行中」の行を消す`,
      ],
    ],
  },
};

/** @hime5 vpa-presets.test.problem.examples */
const EXAMPLES = { ...SETTINGS, ...REFUSALS };

const messageOf = (problems: readonly (readonly string[])[]): string => {
  const texts = pipe(
    problems,
    Arr.map(([head = "", ...lines], index) =>
      Arr.join([`${Num.increment(index)}. ${head}`, ...lines], "\n   "),
    ),
  );
  return `プリセットから設定を組み立てられない（${problems.length} 件）\n\n${Arr.join(texts, "\n\n")}\n`;
};

/** @hime5 vpa-presets.test.problem.sized */
const SIZED = definePreset({
  reason: "大きさを決める",
  parameters: Schema.Struct({ size: Schema.Finite }),
  parts: () => ({}),
});

const configOf = ({ direct, except = {}, local = {}, presets }: Written): object => ({
  ...direct,
  presets: {
    ...pipe(local, Rec.map(definePreset)),
    except: pipe(
      except,
      Rec.map((part) => ({ 移行中: part })),
    ),
    ...presets,
  },
});

const composedOf = ({ presets, spare, root = {}, workspace = {} }: Example): unknown => {
  const catalog = { sized: SIZED, ...pipe({ ...presets, ...spare }, Rec.map(definePreset)) };
  const enabled = pipe(
    presets,
    Rec.map(() => true),
  );
  const sources = [
    { name: "msch", isDistributor: true, config: { presets: enabled } },
    { name: CONFIG, config: configOf(root) },
    { name: WORKSPACE_CONFIG, directory: "libs/a", config: configOf(workspace) },
  ];
  return Effect.suspend(() => composeFrom(catalog)(sources, Option.none())).pipe(
    Effect.match({
      onFailure: ({ message }): unknown => message,
      onSuccess: (settings): unknown => settings,
    }),
    Effect.catchCause((cause) => Effect.succeed(String(cause))),
    Effect.runSync,
  );
};

const exampleOf = ({ name }: Plan): Example => EXAMPLES[name] ?? { presets: {} };

const valuesIn = (observations: readonly Observation[]): readonly unknown[] =>
  pipe(
    observations,
    Arr.map(({ value }) => value),
  );

/** @hime5 vpa-presets.test.problem.given */
const GIVEN = "each example gives these settings or this text";

oracleProperty({
  id: "vpa-presets.problem.examples",
  owns: [
    "src/compose/problem.ts#presetError",
    "src/compose/topics.ts#topicsIn",
    "src/compose/topic.ts#topicOf",
    "src/compose/topic.ts#itemTopics",
    "src/compose/topic.ts#partAt",
    "src/compose/topic.ts#lineOf",
    "src/compose/section.ts#areaIn",
    "src/compose/section.ts#merged",
    "src/compose/section.ts#layersIn",
    "src/compose/fields.ts#topicsAt",
    "src/compose/settle.ts#settled",
    "src/compose/settle.ts#clashesIn",
    "src/compose/settle.ts#leaksIn",
    "src/compose/settle.ts#isKnownAtRoot",
    "src/compose/bans.ts#dependencyTopics",
    "src/compose/bans.ts#fileTopics",
    "src/compose/sources.ts#readSources",
    "src/define-preset.ts#definePreset",
    "src/define-preset.ts#isPreset",
  ],
  law: {
    statement:
      "Each of these repositories gets the settings, or the text of the errors, that are written beside it.",
    authority: "libs/vpa-presets/skills/choose-presets/references/composition.md",
    limits: "The examples of this file.",
  },
  histories: pipe(
    Rec.keys(EXAMPLES),
    Arr.map((name): Plan => ({ name })),
  ),
  model: (plan) => {
    const { settings, told } = exampleOf(plan);
    if (Predicate.isUndefined(told)) {
      return settings;
    }
    return messageOf(told);
  },
  driver: (plan, observe) => {
    observe(COMPOSED, composedOf(exampleOf(plan)));
  },
  check: (_plan, observations, expected) =>
    differs(COMPOSED, GIVEN, valuesIn(observations), [expected]) ?? pass,
  calibrations: [
    {
      name: "gives nothing",
      law: GIVEN,
      history: { enumerated: 0 },
      driver: (_plan, observe): void => {
        observe(COMPOSED, {});
      },
    },
  ],
});
