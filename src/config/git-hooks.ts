import { Schema } from "effect";

/** @hime5 vite-plus-adopt.config.git-hooks.commands */
const Commands = Schema.String.pipe(Schema.Array, Schema.optional);

/** @hime5 vite-plus-adopt.git-hooks.section-schema */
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

export type GitHooksSection = typeof GitHooksSectionSchema.Encoded;
