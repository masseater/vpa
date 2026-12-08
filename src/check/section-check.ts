import { Effect, Function as Fn, Option, pipe } from "effect";

import type { ToolSection, ToolSections } from "#/config/index.ts";
import type { Report } from "#/report.ts";

import type { Check, CheckContext, CheckError, CheckServices } from "./check.ts";

/**
 * Check body that receives one config section known to be present.
 * @internal
 */
export type SectionRun<Key extends ToolSection> = (
  section: NonNullable<ToolSections[Key]>,
  context: CheckContext,
) => Effect.Effect<Report, CheckError, CheckServices>;

/**
 * Argument count at which withSection is called data-first rather than curried.
 * @hime5 vite-plus-adopt.section-check.data-first-arity
 */
const DATA_FIRST_ARITY = 2;

/**
 * Makes a check that runs only when its config section is set and is skipped otherwise.
 * @internal
 */
export const withSection: {
  <Key extends ToolSection>(run: SectionRun<Key>): (key: Key) => Check;
  <Key extends ToolSection>(key: Key, run: SectionRun<Key>): Check;
} = Fn.dual(
  DATA_FIRST_ARITY,
  <Key extends ToolSection>(key: Key, run: SectionRun<Key>): Check =>
    (context) =>
      pipe(
        Option.fromNullishOr(context.config[key]),
        Option.match({
          onNone: () => Effect.succeedNone,
          onSome: (section) => Effect.asSome(run(section, context)),
        }),
      ),
);
