#!/usr/bin/env node
import { enableCompileCache, setSourceMapsSupport } from "node:module";

enableCompileCache();
setSourceMapsSupport(true, { nodeModules: true });

const { runVpa } = await import("#/install.ts");
const { default: manifest } = await import("#package.json", { with: { type: "json" } });

runVpa(manifest.version);
