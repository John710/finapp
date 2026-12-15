/**
 * FinApp MCP — local stdio entrypoint.
 *
 * Configuration comes from the environment the MCP client spawns us with:
 * FINAPP_URL (the FinApp origin) and FINAPP_TOKEN (a personal API token created
 * in FinApp settings; FINAPP_API_TOKEN is accepted as an alias). Everything is
 * written to stderr only — stdout is the MCP protocol channel.
 */
import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";

import { FinappClient } from "./client.mjs";
import { registerFinappTools } from "./tools.mjs";

function readConfig(env) {
  const baseUrl = env.FINAPP_URL?.trim();
  const token = env.FINAPP_TOKEN?.trim() || env.FINAPP_API_TOKEN?.trim();
  if (!baseUrl || !token) {
    throw new Error(
      "FINAPP_URL and FINAPP_TOKEN must be set (create a personal API token in FinApp settings).",
    );
  }
  const url = new URL(baseUrl);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("FINAPP_URL must start with http:// or https://");
  }
  const parsedTimeout = Number.parseInt(env.FINAPP_TIMEOUT_MS ?? "", 10);
  const timeoutMs =
    Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : 30000;
  return { baseUrl: url.origin, token, timeoutMs };
}

async function main() {
  const { baseUrl, token, timeoutMs } = readConfig(process.env);
  const client = new FinappClient({ baseUrl, token, timeoutMs });

  const server = new McpServer({ name: "finapp", version: "1.0.0" });
  registerFinappTools(server, client);
  await server.connect(new StdioServerTransport());
}

main().catch((err) => {
  console.error(`finapp-mcp: ${err?.message ?? "failed to start"}`);
  process.exit(1);
});
