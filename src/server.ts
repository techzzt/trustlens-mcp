import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { runConditionAblation } from "./ablation.js";
import {
  attachMissedLinks,
  evaluateConditions,
  extractConditions,
  segmentResponse,
} from "./audit.js";
import { runCrossCheck } from "./crosscheck.js";
import {
  formatAblationMarkdown,
  formatAuditMarkdown,
  formatCrossCheckMarkdown,
} from "./format.js";
import { listPresetSummaries } from "./presets.js";
import { getAvailableProviders, type CompletionClient } from "./providers.js";
import {
  MAX_CUSTOM_MODELS,
  MAX_PROMPT_CHARS,
  MAX_RESPONSE_CHARS,
  clampText,
} from "./security.js";
import { AuditStore } from "./store.js";
import type { AuditRecord, PresetId } from "./types.js";
import { loadAuditAppHtml } from "./ui-loader.js";

// MCP App UI resource URI
export const AUDIT_APP_URI = "ui://trustlens/audit.html";

// MCP App MIME type
export const MCP_APP_MIME = "text/html;profile=mcp-app";

// Server creation options
export interface TrustLensServerOptions {
  store?: AuditStore;
  completionClient?: CompletionClient;
  appHtmlProvider?: () => string;
}

// Inline MCP App tool metadata
const INLINE_UI_META = {
  ui: {
    resourceUri: AUDIT_APP_URI,
    visibility: ["model", "app"],
  },
};

// Create configured TrustLens MCP server
export function createTrustLensServer(options: TrustLensServerOptions = {}): McpServer {
  const store = options.store ?? new AuditStore();
  const getHtml = options.appHtmlProvider ?? loadAuditAppHtml;

  const server = new McpServer({
    name: "trustlens-mcp",
    version: "0.1.0",
  });

  // Inline HTML UI resource
  server.registerResource(
    "trustlens_audit_ui",
    AUDIT_APP_URI,
    {
      title: "TrustLens Audit View",
      description: "Minimal 2-color inline audit view for TrustLens",
      mimeType: MCP_APP_MIME,
      _meta: {
        ui: {
          prefersBorder: false,
        },
      },
    },
    async () => ({
      contents: [
        {
          uri: AUDIT_APP_URI,
          mimeType: MCP_APP_MIME,
          text: getHtml(),
        },
      ],
    }),
  );

  // Slash command prompt: /trustlens
  server.registerPrompt(
    "trustlens",
    {
      title: "TrustLens Audit",
      description: "Audit an assistant response against user prompt conditions",
      argsSchema: {
        user_prompt: z.string().optional().describe("Original user prompt"),
        assistant_response: z.string().optional().describe("Assistant response to audit"),
      },
    },
    async ({ user_prompt, assistant_response }) => {
      const promptSnippet = user_prompt ? `\n\nUser Prompt:\n${user_prompt}` : "";
      const responseSnippet = assistant_response
        ? `\n\nAssistant Response:\n${assistant_response}`
        : "";

      return {
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: [
                "Run TrustLens condition auditing on the target prompt and response.",
                "1. Call `trustlens_audit` with `prompt` and `response` (extract explicit conditions as bullets and flag missed conditions).",
                "2. Do NOT run `trustlens_crosscheck` or `trustlens_ablation` automatically unless the user asks for them.",
                "3. Present the concise audit summary.",
              ].join("\n") + promptSnippet + responseSnippet,
            },
          },
        ],
      };
    },
  );

  // Tool 1: Condition extraction & audit
  server.registerTool(
    "trustlens_audit",
    {
      title: "TrustLens Condition Audit",
      description:
        "Extract prompt conditions into bullets, flag missed conditions, and render the inline TrustLens audit view.",
      inputSchema: {
        prompt: z.string().optional().describe("Original user prompt"),
        response: z.string().optional().describe("Assistant response to audit"),
        conditions: z
          .array(z.string())
          .optional()
          .describe("Optional pre-extracted condition bullets"),
      },
      _meta: INLINE_UI_META,
    },
    async ({ prompt, response, conditions }) => {
      const cleanPrompt = clampText(prompt ?? "", MAX_PROMPT_CHARS);
      const cleanResponse = clampText(response ?? "", MAX_RESPONSE_CHARS);

      if (!cleanPrompt && !cleanResponse) {
        const latest = store.latest();

        if (latest) {
          return {
            content: [{ type: "text", text: formatAuditMarkdown(latest) }],
            structuredContent: latest as unknown as Record<string, unknown>,
          };
        }

        const emptyRecord = buildEmptyRecord(store.createId());
        return {
          content: [
            {
              type: "text",
              text: "Provide `prompt` and `response` to run a TrustLens audit.",
            },
          ],
          structuredContent: emptyRecord as unknown as Record<string, unknown>,
        };
      }

      const segments = segmentResponse(cleanResponse);
      const extracted = extractConditions(cleanPrompt, conditions);
      const evaluated = evaluateConditions(extracted, cleanResponse, segments);
      attachMissedLinks(evaluated, segments);

      const record: AuditRecord = {
        auditId: store.createId(),
        createdAt: new Date().toISOString(),
        prompt: cleanPrompt,
        response: cleanResponse,
        conditions: evaluated,
        segments,
        disputes: [],
        crossCheck: null,
        ablation: null,
        availableProviders: getAvailableProviders(),
        presets: listPresetSummaries(),
      };

      store.save(record);

      return {
        content: [{ type: "text", text: formatAuditMarkdown(record) }],
        structuredContent: record as unknown as Record<string, unknown>,
      };
    },
  );

  // Tool 2: On-demand multi-model cross-check
  server.registerTool(
    "trustlens_crosscheck",
    {
      title: "TrustLens Multi-Model Cross-Check",
      description:
        "On-demand cross-check across diverse model families (presets: fast_free, balanced, deep_pro, custom).",
      inputSchema: {
        auditId: z.string().optional().describe("Existing audit ID to update"),
        prompt: z.string().optional().describe("User prompt (used when auditId is omitted)"),
        response: z.string().optional().describe("Assistant response (used when auditId is omitted)"),
        preset: z
          .enum(["fast_free", "balanced", "deep_pro", "custom"])
          .default("balanced")
          .describe("Model preset"),
        customModels: z
          .array(z.string().min(1).max(120).regex(/^[A-Za-z0-9._:/-]+$/))
          .max(MAX_CUSTOM_MODELS)
          .optional()
          .describe("Custom model IDs when preset is custom"),
      },
      _meta: INLINE_UI_META,
    },
    async ({ auditId, prompt, response, preset, customModels }) => {
      const record = resolveOrCreateAudit(store, auditId, prompt, response);

      if (!record) {
        return {
          content: [
            {
              type: "text",
              text: "No audit found. Pass `auditId` or both `prompt` and `response`.",
            },
          ],
          isError: true,
        };
      }

      const result = await runCrossCheck({
        prompt: record.prompt,
        response: record.response,
        segments: record.segments,
        preset: preset as PresetId,
        customModels,
        client: options.completionClient,
      });

      record.crossCheck = result;
      record.disputes = result.disputes;
      record.availableProviders = getAvailableProviders();
      store.save(record);

      return {
        content: [{ type: "text", text: formatCrossCheckMarkdown(record.auditId, result) }],
        structuredContent: record as unknown as Record<string, unknown>,
      };
    },
  );

  // Tool 3: On-demand leave-one-out condition ablation
  server.registerTool(
    "trustlens_ablation",
    {
      title: "TrustLens Condition Ablation",
      description:
        "On-demand leave-one-out condition ablation measuring impact % per condition.",
      inputSchema: {
        auditId: z.string().optional().describe("Existing audit ID to update"),
        prompt: z.string().optional().describe("User prompt (used when auditId is omitted)"),
        response: z.string().optional().describe("Assistant response (used when auditId is omitted)"),
        conditions: z.array(z.string()).optional().describe("Optional explicit condition list"),
        mode: z
          .enum(["auto", "llm", "local"])
          .default("auto")
          .describe("Execution mode: auto, llm, or local"),
      },
      _meta: INLINE_UI_META,
    },
    async ({ auditId, prompt, response, conditions, mode }) => {
      const record = resolveOrCreateAudit(store, auditId, prompt, response, conditions);

      if (!record) {
        return {
          content: [
            {
              type: "text",
              text: "No audit found. Pass `auditId` or both `prompt` and `response`.",
            },
          ],
          isError: true,
        };
      }

      const result = await runConditionAblation({
        prompt: record.prompt,
        response: record.response,
        conditions: record.conditions,
        mode,
        client: options.completionClient,
      });

      const impactMap = new Map(result.entries.map((e) => [e.conditionId, e.impactPct]));

      for (const cond of record.conditions) {
        const pct = impactMap.get(cond.id);

        if (typeof pct === "number") {
          cond.impactPct = pct;
        }
      }

      record.ablation = result;
      record.availableProviders = getAvailableProviders();
      store.save(record);

      return {
        content: [{ type: "text", text: formatAblationMarkdown(record.auditId, result) }],
        structuredContent: record as unknown as Record<string, unknown>,
      };
    },
  );

  return server;
}

// Resolve existing audit or build one from raw inputs
function resolveOrCreateAudit(
  store: AuditStore,
  auditId?: string,
  prompt?: string,
  response?: string,
  conditions?: string[],
): AuditRecord | null {
  const cleanPrompt = clampText(prompt ?? "", MAX_PROMPT_CHARS);
  const cleanResponse = clampText(response ?? "", MAX_RESPONSE_CHARS);

  if (auditId) {
    const existing = store.get(auditId);

    if (existing) {
      if (conditions && conditions.length > 0) {
        const extracted = extractConditions(existing.prompt, conditions);
        const evaluated = evaluateConditions(extracted, existing.response, existing.segments);
        attachMissedLinks(evaluated, existing.segments);
        existing.conditions = evaluated;
      }

      return existing;
    }

    // Reject unknown explicit auditId unless raw inputs are supplied
    if (!cleanPrompt && !cleanResponse) {
      return null;
    }
  }

  if (!cleanPrompt && !cleanResponse) {
    return store.latest() ?? null;
  }

  const segments = segmentResponse(cleanResponse);
  const extracted = extractConditions(cleanPrompt, conditions);
  const evaluated = evaluateConditions(extracted, cleanResponse, segments);
  attachMissedLinks(evaluated, segments);

  return {
    auditId: store.createId(),
    createdAt: new Date().toISOString(),
    prompt: cleanPrompt,
    response: cleanResponse,
    conditions: evaluated,
    segments,
    disputes: [],
    crossCheck: null,
    ablation: null,
    availableProviders: getAvailableProviders(),
    presets: listPresetSummaries(),
  };
}

// Empty placeholder audit record
function buildEmptyRecord(auditId: string): AuditRecord {
  return {
    auditId,
    createdAt: new Date().toISOString(),
    prompt: "",
    response: "",
    conditions: [],
    segments: [],
    disputes: [],
    crossCheck: null,
    ablation: null,
    availableProviders: getAvailableProviders(),
    presets: listPresetSummaries(),
  };
}
