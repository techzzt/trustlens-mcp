import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { afterEach, describe, expect, it } from "vitest";
import { AUDIT_APP_URI, MCP_APP_MIME, createTrustLensServer } from "../src/server.js";
import type { AuditRecord } from "../src/types.js";

describe("TrustLens MCP server end-to-end", () => {
  let closePair: (() => Promise<void>) | null = null;

  afterEach(async () => {
    if (closePair) {
      await closePair();
      closePair = null;
    }
  });

  async function setupClient() {
    const server = createTrustLensServer({
      appHtmlProvider: () => "<!DOCTYPE html><html><body><div id='app'></div></body></html>",
    });

    const client = new Client({ name: "trustlens-test-client", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    closePair = async () => {
      await client.close();
      await server.close();
    };

    return client;
  }

  it("exposes UI resource, /trustlens prompt, and inline UI tools", async () => {
    const client = await setupClient();

    const tools = await client.listTools();
    const names = tools.tools.map((t) => t.name);
    expect(names).toEqual([
      "trustlens_audit",
      "trustlens_crosscheck",
      "trustlens_ablation",
    ]);

    const auditTool = tools.tools.find((t) => t.name === "trustlens_audit");
    expect((auditTool?._meta as { ui?: { resourceUri?: string } })?.ui?.resourceUri).toBe(
      AUDIT_APP_URI,
    );

    const resources = await client.listResources();
    expect(resources.resources.some((r) => r.uri === AUDIT_APP_URI)).toBe(true);

    const readRes = await client.readResource({ uri: AUDIT_APP_URI });
    const first = readRes.contents[0];
    expect(first?.mimeType).toBe(MCP_APP_MIME);
    expect("text" in first! ? first.text : "").toContain("<div id='app'>");

    const prompts = await client.listPrompts();
    expect(prompts.prompts.some((p) => p.name === "trustlens")).toBe(true);

    const promptRes = await client.getPrompt({
      name: "trustlens",
      arguments: { user_prompt: "Return JSON", assistant_response: "Hello" },
    });
    expect(promptRes.messages[0]?.content.type).toBe("text");
  });

  it("runs audit -> ablation -> crosscheck workflow over MCP protocol", async () => {
    const client = await setupClient();

    const auditRes = await client.callTool({
      name: "trustlens_audit",
      arguments: {
        prompt: "- Return JSON\n- Keep under 20 words",
        response: "Plain response without json.",
      },
    });

    const auditData = auditRes.structuredContent as unknown as AuditRecord;
    expect(auditData.auditId).toMatch(/^tl_/);
    expect(auditData.conditions).toHaveLength(2);
    expect(auditData.conditions[0]?.status).toBe("missed");

    const ablationRes = await client.callTool({
      name: "trustlens_ablation",
      arguments: {
        auditId: auditData.auditId,
        mode: "local",
      },
    });

    const ablated = ablationRes.structuredContent as unknown as AuditRecord;
    expect(ablated.ablation?.method).toBe("local_heuristic");
    expect(typeof ablated.conditions[0]?.impactPct).toBe("number");

    const crossRes = await client.callTool({
      name: "trustlens_crosscheck",
      arguments: {
        auditId: auditData.auditId,
        preset: "fast_free",
      },
    });

    const crossed = crossRes.structuredContent as unknown as AuditRecord;
    expect(crossed.crossCheck?.preset).toBe("fast_free");
  });

  it("returns clean error when crosscheck is called with no audit state", async () => {
    const client = await setupClient();

    const res = await client.callTool({
      name: "trustlens_crosscheck",
      arguments: { preset: "balanced" },
    });

    expect(res.isError).toBe(true);
  });

  it("rejects unknown explicit auditId instead of mutating latest audit", async () => {
    const client = await setupClient();

    const auditRes = await client.callTool({
      name: "trustlens_audit",
      arguments: {
        prompt: "- Return JSON",
        response: '{"ok": true}',
      },
    });
    const auditData = auditRes.structuredContent as unknown as AuditRecord;

    const badRes = await client.callTool({
      name: "trustlens_crosscheck",
      arguments: {
        auditId: "tl_nonexistent",
        preset: "balanced",
      },
    });

    expect(badRes.isError).toBe(true);
    expect(auditData.auditId).not.toBe("tl_nonexistent");
  });
});
