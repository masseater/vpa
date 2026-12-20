#!/usr/bin/env node
import { enableCompileCache, setSourceMapsSupport } from "node:module";

enableCompileCache();
setSourceMapsSupport(true, { nodeModules: true });

const { runTool } = await import("@r_masseater/vpa");
const { dependencyRules } = await import("#/index.ts");

runTool(dependencyRules);
