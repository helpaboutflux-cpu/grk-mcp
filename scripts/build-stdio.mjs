// Builds dist/stdio.js — a self-contained Node (>=18) bundle of the local stdio MCP server.
import esbuild from "esbuild";
import { chmodSync, statSync, mkdirSync } from "node:fs";

mkdirSync("dist", { recursive: true });
const result = await esbuild.build({
  entryPoints: ["src/stdio.ts"],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node18",
  outfile: "dist/stdio.js",
  // hashbang is taken from src/stdio.ts (first line) — no extra banner needed.
  legalComments: "none",
  minify: false,
  logLevel: "warning",
  metafile: true,
});
chmodSync("dist/stdio.js", 0o755);
const size = statSync("dist/stdio.js").size;
console.log(`dist/stdio.js built: ${(size / 1024).toFixed(1)} KB`);
if (result.errors?.length) {
  console.error(result.errors);
  process.exit(1);
}
