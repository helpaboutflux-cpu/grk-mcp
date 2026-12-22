#!/usr/bin/env node
// grk-mcp local stdio MCP entrypoint (Node >= 18).
// Run:  GENRANK_API_KEY=grk_... node dist/stdio.js   or   npx github:helpaboutflux-cpu/grk-mcp

import process from "node:process";
import { MemoryCache } from "./core/cache";
import { GenRankClient } from "./core/client";
import { handleRpcPayload, MCP_SERVER_CARD } from "./mcp";
import {
  GITHUB_URL,
  MCP_ENDPOINT,
  SERVER_NAME,
  SERVER_TITLE,
  VERSION,
  DISCLAIMER,
  SOURCE,
} from "./core/constants";

function log(msg: string): void {
  process.stderr.write(`[grk-mcp] ${msg}\n`);
}

function usage(): string {
  return [
    `${SERVER_NAME} v${VERSION} — ${SERVER_TITLE} (GenRank.com MCP server, stdio)`,
    "",
    "Usage:",
    "  GENRANK_API_KEY=grk_... grk-mcp        Start the MCP stdio server (newline-delimited JSON-RPC)",
    "  grk-mcp --info                         Print server info / tool list as JSON",
    "  grk-mcp --version                      Print version",
    "",
    "Environment:",
    "  GENRANK_API_KEY   Free key from https://www.genrank.com/api-key (optional; without it the",
    "                     server replies from the verified 2026-12-22 fallback snapshot)",
    "",
    `Remote (no install) endpoint: ${MCP_ENDPOINT}`,
    `Source: ${GITHUB_URL}`,
    SOURCE,
    DISCLAIMER,
  ].join("\n");
}

function write(obj: unknown): void {
  process.stdout.write(JSON.stringify(obj) + "\n");
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(usage() + "\n");
    return;
  }
  if (argv.includes("--version") || argv.includes("-v")) {
    process.stdout.write(VERSION + "\n");
    return;
  }
  if (argv.includes("--info")) {
    process.stdout.write(JSON.stringify(MCP_SERVER_CARD, null, 2) + "\n");
    return;
  }

  const apiKey = process.env.GENRANK_API_KEY?.trim() || null;
  if (!apiKey) {
    log("GENRANK_API_KEY is not set — replying from the verified fallback snapshot only.");
    log("Get a free GenRank API key at https://www.genrank.com/api-key");
  }
  log(`${SERVER_NAME} v${VERSION} stdio server ready (key ${apiKey ? "configured" : "missing"})`);

  const store = new MemoryCache();
  const client = new GenRankClient({ apiKey, store });

  let buffer = "";
  let chain: Promise<void> = Promise.resolve();

  const processLine = async (rawLine: string): Promise<void> => {
    const line = rawLine.replace(/\r$/, "").trim();
    if (!line) return;
    if (/^content-(length|type):/i.test(line)) return; // tolerate LSP-style header lines
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      write({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
      return;
    }
    try {
      const out = await handleRpcPayload(parsed, { client, source: "stdio" });
      if (Array.isArray(parsed)) {
        if (out.responses.length) write(out.responses);
      } else if (out.responses.length) {
        write(out.responses[0]);
      }
    } catch (e) {
      log(`internal error: ${(e as Error).message || e}`);
      write({ jsonrpc: "2.0", id: null, error: { code: -32603, message: "Internal error" } });
    }
  };

  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk: string) => {
    buffer += chunk;
    let idx: number;
    while ((idx = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, idx);
      buffer = buffer.slice(idx + 1);
      chain = chain.then(() => processLine(line));
    }
  });
  process.stdin.on("end", () => {
    if (buffer.trim()) {
      const rest = buffer;
      buffer = "";
      chain = chain.then(() => processLine(rest));
    }
    chain.then(() => process.exit(0)).catch(() => process.exit(1));
  });
  process.stdin.on("error", (e: Error) => {
    log(`stdin error: ${e.message}`);
    process.exit(1);
  });
  // Keep the process alive while stdin is open.
}

main().catch((e) => {
  log(`fatal: ${(e as Error).stack || e}`);
  process.exit(1);
});
