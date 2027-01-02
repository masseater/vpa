import { EVERY_FILE } from "#/every-file.ts";

/** @hime5 vpa-fallow.fallow-runs */
export const RUNS: readonly (readonly string[])[] = [
  ["--skip-analyses", "health"],
  ["dead-code", EVERY_FILE],
  ["architecture", EVERY_FILE],
  ["health", "--complexity", "--coverage-gaps", "--css"],
  ["security"],
];
