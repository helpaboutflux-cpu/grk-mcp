// Clean MCP JSON-RPC 2.0 handler shared by the Streamable HTTP endpoint (Worker)
// and the local stdio entrypoint. Implements: initialize, notifications/initialized,
// ping, tools/list, tools/call.

import type { GenRankClient } from "./core/client";
import { TOOLS, getTool, executeTool } from "./core/tools";
import {
  DISCLAIMER,
  MCP_DEFAULT_PROTOCOL_VERSION,
  MCP_PROTOCOL_VERSIONS,
  SERVER_INSTRUCTIONS,
  SERVER_NAME,
  SERVER_TITLE,
  SITE_BASE,
  SOURCE,
  VERSION,
} from "./core/constants";
import type { ToolMeta } from "./core/types";

export interface JsonRpcMessage {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: string | number | null;
  result?: unknown;
  error?: { code: number; message: string; data?: unknown };
}

export interface McpContext {
  client: GenRankClient;
  userKey?: boolean;
  source?: string;
}

export interface RpcOutcome {
  response: JsonRpcResponse | null; // null for notifications
  meta?: ToolMeta | null;
  tool?: string;
}

export function negotiateProtocolVersion(requested: unknown): string {
  if (typeof requested === "string" && MCP_PROTOCOL_VERSIONS.includes(requested)) return requested;
  return MCP_DEFAULT_PROTOCOL_VERSION;
}

export function toolsListResult() {
  return {
    tools: TOOLS.map((t) => ({
      name: t.name,
      title: t.title,
      description: t.description,
      inputSchema: t.inputSchema,
      annotations: {
        title: t.title,
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    })),
  };
}

const ERR = {
  PARSE: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL: -32603,
};

function rpcError(id: string | number | null, code: number, message: string, data?: unknown): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: data !== undefined ? { code, message, data } : { code, message } };
}

export async function handleRpcMessage(msg: JsonRpcMessage, ctx: McpContext): Promise<RpcOutcome> {
  if (!msg || typeof msg !== "object" || Array.isArray(msg)) {
    return { response: rpcError(null, ERR.INVALID_REQUEST, "Invalid Request: JSON-RPC message must be an object") };
  }
  const isNotification = msg.id === undefined;
  const id = msg.id === undefined ? null : msg.id;
  if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string") {
    if (isNotification) return { response: null };
    return { response: rpcError(id, ERR.INVALID_REQUEST, "Invalid Request: jsonrpc must be \"2.0\" and method must be a string") };
  }
  if (isNotification) {
    // notifications/initialized, notifications/cancelled, ... : no response
    return { response: null };
  }
  const params = (msg.params && typeof msg.params === "object" ? msg.params : {}) as Record<string, unknown>;

  switch (msg.method) {
    case "initialize": {
      const protocolVersion = negotiateProtocolVersion(params.protocolVersion);
      return {
        response: {
          jsonrpc: "2.0",
          id,
          result: {
            protocolVersion,
            capabilities: { tools: { listChanged: false } },
            serverInfo: {
              name: SERVER_NAME,
              title: SERVER_TITLE,
              version: VERSION,
              websiteUrl: SITE_BASE,
            },
            instructions: SERVER_INSTRUCTIONS,
          },
        },
      };
    }
    case "ping":
      return { response: { jsonrpc: "2.0", id, result: {} } };
    case "tools/list":
      return { response: { jsonrpc: "2.0", id, result: toolsListResult() } };
    case "tools/call": {
      const name = typeof params.name === "string" ? params.name : "";
      const toolDef = getTool(name);
      if (!toolDef) {
        return { response: rpcError(id, ERR.INVALID_PARAMS, `Unknown tool: ${name || "(missing)"}. Available: ${TOOLS.map((t) => t.name).join(", ")}`) };
      }
      const args = params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
        ? (params.arguments as Record<string, unknown>)
        : {};
      const exec = await executeTool(name, args, { client: ctx.client, userKey: ctx.userKey });
      const textBlock = exec.summary;
      const jsonBlock = JSON.stringify(exec.structured, null, 2);
      return {
        response: {
          jsonrpc: "2.0",
          id,
          result: {
            content: [
              { type: "text", text: textBlock },
              { type: "text", text: jsonBlock },
            ],
            structuredContent: exec.structured,
            isError: !exec.ok,
          },
        },
        meta: exec.meta,
        tool: name,
      };
    }
    case "resources/list":
      return { response: { jsonrpc: "2.0", id, result: { resources: [] } } };
    case "prompts/list":
      return { response: { jsonrpc: "2.0", id, result: { prompts: [] } } };
    default:
      return { response: rpcError(id, ERR.METHOD_NOT_FOUND, `Method not found: ${msg.method}`) };
  }
}

export interface BatchOutcome {
  responses: JsonRpcResponse[];
  responsesById: JsonRpcResponse[];
  metas: ToolMeta[];
}

export async function handleRpcPayload(payload: unknown, ctx: McpContext): Promise<BatchOutcome> {
  const messages: JsonRpcMessage[] = Array.isArray(payload) ? (payload as JsonRpcMessage[]) : [payload as JsonRpcMessage];
  if (Array.isArray(payload) && payload.length === 0) {
    const err = rpcError(null, ERR.INVALID_REQUEST, "Invalid Request: empty batch");
    return { responses: [err], responsesById: [err], metas: [] };
  }
  const responses: JsonRpcResponse[] = [];
  const metas: ToolMeta[] = [];
  for (const m of messages) {
    const out = await handleRpcMessage(m, ctx);
    if (out.response) responses.push(out.response);
    if (out.meta) metas.push(out.meta);
  }
  return { responses, responsesById: responses, metas };
}

export const MCP_SERVER_CARD = {
  name: SERVER_NAME,
  title: SERVER_TITLE,
  version: VERSION,
  description:
    "GenRank.com API v2의 AI 추천 합의 순위·매트릭스·추이·인용 출처·공동 언급·지역 비교를 제공하는 MCP 서버. " +
    "출처: GenRank.com · " + DISCLAIMER,
  transport: ["streamable-http", "stdio"],
  endpoint: `${SITE_BASE}/mcp`,
  protocolVersions: MCP_PROTOCOL_VERSIONS,
  tools: TOOLS.map((t) => ({ name: t.name, title: t.title, summary: t.summary })),
  attribution: { source: SOURCE, disclaimer: DISCLAIMER, site: "https://www.genrank.com" },
};

export { ERR };
