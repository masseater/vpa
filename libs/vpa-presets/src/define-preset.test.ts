import { differs, oracleProperty, pass } from "@tanstack/oracles";
import type { Observation } from "@tanstack/oracles";
import { Array as Arr, Effect, Option, Result, Schema, pipe } from "effect";

import { definePreset } from "./define-preset.ts";
import type { Preset } from "./define-preset.ts";

/** @hime5 vpa-presets.test.define-preset.kind */
type Kind = "optional" | "plain" | "required";

/** @hime5 vpa-presets.test.define-preset.plan */
interface Plan {
  readonly kind: Kind;
  readonly choice: unknown;
}

/** @hime5 vpa-presets.test.define-preset.checkpoint */
const READ = "read";

/** @hime5 vpa-presets.test.define-preset.refused */
const REFUSED = "refused";

/** @hime5 vpa-presets.test.define-preset.reason */
const REASON = "one decision";

/** @hime5 vpa-presets.test.define-preset.size */
const SIZE = "5 MB";

/** @hime5 vpa-presets.test.define-preset.given-size */
const GIVEN_SIZE = 5;

/** @hime5 vpa-presets.test.define-preset.exceptions */
const EXCEPT = { other: { build: { minify: false } } };

/** @hime5 vpa-presets.test.define-preset.kinds */
const KINDS: readonly Kind[] = ["plain", "optional", "required"];

/** @hime5 vpa-presets.test.define-preset.choices */
const CHOICES: readonly unknown[] = [
  true,
  {},
  { size: SIZE },
  { size: GIVEN_SIZE },
  { size: SIZE, sise: SIZE },
  SIZE,
  false,
];

/** @hime5 vpa-presets.test.define-preset.plans */
const PLANS: readonly Plan[] = Arr.cartesianWith(KINDS, CHOICES, (kind, choice) => ({
  kind,
  choice,
}));

const bodyWith = (mode: string): object => ({
  reason: REASON,
  parts: { build: { outDir: mode } },
  except: EXCEPT,
});

const expectedFor = ({ kind, choice }: Plan): unknown => {
  const index = CHOICES.indexOf(choice);
  const accepted: Readonly<Record<Kind, readonly unknown[]>> = {
    plain: [bodyWith("fixed")],
    optional: [bodyWith("none"), bodyWith("none"), bodyWith(SIZE)],
    required: [REFUSED, REFUSED, bodyWith(SIZE)],
  };
  return { reason: REASON, body: accepted[kind][index] ?? REFUSED };
};

const presetOf = (kind: Kind): Preset => {
  const presets: Readonly<Record<Kind, Preset>> = {
    plain: definePreset({
      reason: REASON,
      parts: { build: { outDir: "fixed" } },
      except: EXCEPT,
    }),
    optional: definePreset({
      reason: REASON,
      parameters: Schema.Struct({ size: Schema.optionalKey(Schema.String) }),
      parts: ({ size = "none" }) => ({ build: { outDir: size } }),
      except: EXCEPT,
    }),
    required: definePreset({
      reason: REASON,
      parameters: Schema.Struct({ size: Schema.String }),
      parts: ({ size }) => ({ build: { outDir: size } }),
      except: EXCEPT,
    }),
  };
  return presets[kind];
};

const readBy = ({ kind, choice }: Plan): object => {
  const { reason, bodyFor } = presetOf(kind);
  const body = Result.getOrElse(bodyFor(choice), () => REFUSED);
  return { reason, body };
};

const seenIn = (observations: readonly Observation[]): unknown =>
  pipe(
    observations,
    Arr.head,
    Option.map(({ value }) => value),
    Option.getOrNull,
  );

/** @hime5 vpa-presets.test.define-preset.law */
const TAKES = "a preset takes `true` and the parameters of its schema, and nothing else";

oracleProperty({
  id: "vpa-presets.define-preset.parameters",
  owns: ["src/define-preset.ts#definePreset"],
  law: {
    statement:
      "A preset without parameters is chosen with `true` and gives its body as it is written. A preset with parameters is chosen with a value that its schema takes, or with `true` when the schema takes an empty object, and gives the parts that its function makes from the parameters beside its reason and its exceptions. Every other choice is refused, also a field that the schema does not know.",
    authority: "libs/vpa-presets/README.md, Core Concepts",
    limits:
      "Three presets, without, with an optional and with a required parameter; seven choices.",
  },
  histories: PLANS,
  model: expectedFor,
  driver: (plan, observe) =>
    Effect.sync(() => readBy(plan)).pipe(
      Effect.catchCause((cause) => Effect.succeed(String(cause))),
      Effect.flatMap((value) =>
        Effect.sync(() => {
          observe(READ, value);
        }),
      ),
      Effect.runPromise,
    ),
  check: (_plan, observations, expected) =>
    differs(READ, TAKES, seenIn(observations), expected) ?? pass,
  calibrations: [
    {
      name: "takes a mistyped parameter",
      law: TAKES,
      history: { enumerated: PLANS.length - KINDS.length },
      corrupt: (): readonly Observation[] => [
        { checkpoint: READ, value: { reason: REASON, body: bodyWith(SIZE) } },
      ],
    },
  ],
});
