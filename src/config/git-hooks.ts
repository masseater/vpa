import { Schema } from "effect";

/** Shell commands a Git hook runs, if any. */
const Commands = Schema.String.pipe(Schema.Array, Schema.optional);

/** Config section listing the commands for each Git hook. */
export const GitHooksSectionSchema = Schema.Struct({
  "applypatch-msg": Commands,
  "commit-msg": Commands,
  "post-applypatch": Commands,
  "post-checkout": Commands,
  "post-commit": Commands,
  "post-merge": Commands,
  "post-rewrite": Commands,
  "pre-applypatch": Commands,
  "pre-auto-gc": Commands,
  "pre-commit": Commands,
  "pre-merge-commit": Commands,
  "pre-push": Commands,
  "pre-rebase": Commands,
  "prepare-commit-msg": Commands,
});

/** Git hooks section as written in vite.config.ts. */
export type GitHooksSection = typeof GitHooksSectionSchema.Encoded;
