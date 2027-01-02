import { library } from "@r_masseater/msch/library";
import { lockedCache } from "@r_masseater/msch/locked-inputs";
import { defineConfig } from "vite-plus";

export default defineConfig({
  presets: {
    oracles: true,
    "published-library": { installSize: "40 MB" },
  },
  pack: await library({ directory: import.meta.dirname }),
  test: {
    include: ["src/**/*.test.ts"],
    testTimeout: 60_000,
  },
  run: {
    tasks: {
      build: { command: "vp pack", cache: lockedCache() },
      test: { command: "vp test run", dependsOn: ["build"], cache: lockedCache() },
    },
  },
});
