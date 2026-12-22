#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createTrustLensServer } from "./server.js";

// Start TrustLens MCP server over stdio
async function main(): Promise<void> {
  const server = createTrustLensServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`trustlens-mcp startup error: ${message}\n`);
  process.exit(1);
});
