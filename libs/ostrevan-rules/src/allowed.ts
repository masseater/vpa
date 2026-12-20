import { defineRule } from "@r_masseater/ostrevan";
import { Effect } from "effect";

import { AllowedSchema, decodedOptions } from "./options.ts";

/** @hime5 ostrevan-rules.allowed.rule */
export const allowed = defineRule({
  meta: {
    description:
      "Lists the dependencies that banned lets a workspace declare. It reports nothing itself.",
  },
  check: ({ options }) => decodedOptions(AllowedSchema)(options).pipe(Effect.as([])),
});
