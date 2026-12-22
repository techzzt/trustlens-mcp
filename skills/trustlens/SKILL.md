---
name: trustlens
description: Audit an assistant response against user prompt conditions, with optional multi-model cross-checking and leave-one-out condition ablation. Use when the user invokes /trustlens or asks to verify missed constraints, disputed claims, or prompt-condition impact.
---

# TrustLens

Run a structured trust audit on a user prompt and assistant response.

## Default Workflow

1. Identify the target `prompt` (user request) and `response` (assistant answer) from the conversation or user input.
2. Call `trustlens_audit` with `prompt` and `response` (and optional `conditions` if you want to supply explicit bullet conditions).
3. Present the concise audit result:
   - Bullet list of prompt conditions (`[PASS]` / `[MISSED]`)
   - Missed conditions highlighted clearly
   - If the host supports MCP Apps, the inline 2-color underline UI renders automatically; otherwise, use the Markdown output.

## On-Demand Follow-Ups

Only run these when the user explicitly requests them (or triggers them from the inline UI):

- **Multi-model cross-check**: Call `trustlens_crosscheck` with `auditId` and `preset` (`fast_free`, `balanced`, `deep_pro`, or `custom` + `customModels`).
- **Leave-one-out ablation**: Call `trustlens_ablation` with `auditId` and `mode` (`auto`, `llm`, or `local`) to report condition impact percentages.

## Fallback Without MCP Server

If the `trustlens-mcp` server is not connected in the current host:

1. Extract every explicit condition from the user prompt as a concise bullet list.
2. Mark each condition `[PASS]` or `[MISSED]` with brief evidence from the response.
3. Flag any uncertain or potentially inaccurate claims separately.
4. Offer to run cross-checking or condition ablation if requested.
