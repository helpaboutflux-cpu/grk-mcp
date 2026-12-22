#!/usr/bin/env node
// Local stdio MCP smoke test: spawns `node dist/stdio.js` and runs
// initialize -> notifications/initialized -> tools/list -> tools/call for all 6 tools.
// Usage: GENRANK_API_KEY=grk_... node scripts/stdio-smoke.mjs [--no-key]
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "..");
const noKey = process.argv.includes("--no-key");

const env = { ...process.env };
if (noKey) delete env.GENRANK_API_KEY;
else if (!env.GENRANK_API_KEY) env.GENRANK_API_KEY = env.GENRANK_API_KEY || "";

const child = spawn(process.execPath, [path.join(root, "dist", "stdio.js")], { env, stdio: ["pipe", "pipe", "pipe"] });
let stderr = "";
child.stderr.on("data", (d) => (stderr += d));

let buf = "";
const waiters = new Map();
child.stdout.on("data", (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf("\n")) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      console.log("NON-JSON stdout line:", line.slice(0, 200));
      continue;
    }
    if (msg.id !== undefined && waiters.has(msg.id)) {
      const { resolve } = waiters.get(msg.id);
      waiters.delete(msg.id);
      resolve(msg);
    } else {
      console.log("unsolicited:", JSON.stringify(msg).slice(0, 200));
    }
  }
});

let seq = 1;
function rpc(method, params, timeoutMs = 45000) {
  const id = seq++;
  const payload = { jsonrpc: "2.0", id, method };
  if (params !== undefined) payload.params = params;
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      waiters.delete(id);
      reject(new Error(`timeout waiting for ${method}`));
    }, timeoutMs);
    waiters.set(id, {
      resolve: (m) => {
        clearTimeout(timer);
        resolve(m);
      },
    });
    child.stdin.write(JSON.stringify(payload) + "\n");
  });
}
function notify(method, params) {
  const payload = { jsonrpc: "2.0", method };
  if (params !== undefined) payload.params = params;
  child.stdin.write(JSON.stringify(payload) + "\n");
}

const results = [];
function check(name, ok, detail = "") {
  results.push({ name, ok: !!ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " — " + detail : ""}`);
}

const PRESET_CALLS = [
  ["get_category_rankings", { key: "products-food-instant", language: "ko", limit: 5 }],
  ["compare_brand_consensus", { query: "컴포즈커피", language: "ko", category_key: "products-food-coffee" }],
  ["get_citation_evidence", { slug: "food-softdrinks-best-zero-soda", language: "ko", limit: 8 }],
  ["compare_regions", { category_key: "software-entertainment-videostreaming", regions: "ko,en", limit: 5 }],
  ["get_brand_history_trends", { target_type: "entity", id_or_key: "tving", language: "ko", weeks: 12 }],
  ["explore_comention_graph", { target_type: "entity", id_or_key: "컴포즈커피", language: "ko", limit: 12 }],
];

async function main() {
  const init = await rpc("initialize", {
    protocolVersion: "2025-06-18",
    capabilities: {},
    clientInfo: { name: "stdio-smoke", version: "1.0.0" },
  });
  check("initialize", !!init.result && init.result.protocolVersion === "2025-06-18", `serverInfo=${init.result?.serverInfo?.name} v${init.result?.serverInfo?.version} proto=${init.result?.protocolVersion}`);
  check("initialize capabilities.tools", !!init.result?.capabilities?.tools);
  check("initialize instructions mention source", (init.result?.instructions || "").includes("출처: GenRank.com"));
  notify("notifications/initialized", {});

  const ping = await rpc("ping", {});
  check("ping", !!ping.result);

  const list = await rpc("tools/list", {});
  const tools = list.result?.tools || [];
  check("tools/list count = 6", tools.length === 6, tools.map((t) => t.name).join(", "));
  check("tools/list schemas present", tools.every((t) => t.inputSchema && t.inputSchema.type === "object"));
  check("tools/list readOnlyHint", tools.every((t) => t.annotations?.readOnlyHint === true));

  for (const [name, args] of PRESET_CALLS) {
    const t0 = Date.now();
    const res = await rpc("tools/call", { name, arguments: args });
    const ms = Date.now() - t0;
    const r = res.result;
    const sc = r?.structuredContent;
    const ok =
      !!r &&
      r.isError === false &&
      Array.isArray(r.content) &&
      r.content.length === 2 &&
      typeof r.content[0].text === "string" &&
      r.content[0].text.includes("출처: GenRank.com") &&
      r.content[0].text.includes("AI 추천 순위는 품질·판매 순위가 아닌") &&
      sc &&
      sc.meta &&
      sc.meta.source === "출처: GenRank.com" &&
      typeof sc.meta.disclaimer === "string" &&
      typeof sc.meta.cached === "boolean" &&
      typeof sc.meta.source_url === "string";
    const meta = sc?.meta || {};
    check(
      `tools/call ${name}`,
      ok,
      `${ms}ms cached=${meta.cached} fallback=${!!meta.fallback} stale=${!!meta.stale} edition=${meta.edition} mv=${meta.methodology_version} url=${meta.source_url}`
    );
    if (!ok) console.log(JSON.stringify(res).slice(0, 800));
  }

  // error handling: unknown tool -> JSON-RPC error -32602
  const bad = await rpc("tools/call", { name: "no_such_tool", arguments: {} });
  check("unknown tool -> -32602", bad.error?.code === -32602, bad.error?.message);
  // invalid input -> isError result with INVALID_INPUT
  const inv = await rpc("tools/call", { name: "compare_brand_consensus", arguments: {} });
  check("missing query -> isError INVALID_INPUT", inv.result?.isError === true && inv.result?.structuredContent?.error?.code === "INVALID_INPUT", inv.result?.structuredContent?.error?.message);
  // unknown method -> -32601
  const nm = await rpc("foo/bar", {});
  check("unknown method -> -32601", nm.error?.code === -32601);

  child.stdin.end();
  await new Promise((r) => child.once("exit", r));
  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} passed${noKey ? " (no-key snapshot mode)" : ""}`);
  if (stderr.trim()) console.log("--- stderr ---\n" + stderr.trim());
  if (failed.length) process.exit(1);
}

main().catch((e) => {
  console.error("SMOKE ERROR:", e);
  child.kill();
  process.exit(1);
});
