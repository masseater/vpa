import { library } from "@r_masseater/msch/library";
import { LOCKED } from "@r_masseater/msch/locked-inputs";
import { defineConfig } from "vite-plus";

export default defineConfig({
  msch: {
    publish: { installSize: "5 MB" },
  },
  pack: await library({ directory: import.meta.dirname }),
  test: {
    include: ["src/**/*.test.ts"],
  },
  run: {
    tasks: {
      build: { command: "vp pack", cache: LOCKED },
      test: { command: "vp test run", dependsOn: ["build"], cache: LOCKED },
      verify: { command: [], dependsOn: ["codegen:check"] },
      codegen: { command: "node bin/codegen.ts", cache: false },
      "codegen:check": { command: "node bin/codegen.ts --check", cache: LOCKED },
    },
  },
});
