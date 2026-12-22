import { describe, expect, it } from "vitest";
import {
  computeTokenDivergence,
  removeConditionFromPrompt,
  runConditionAblation,
} from "../src/ablation.js";
import { evaluateConditions, extractConditions, segmentResponse } from "../src/audit.js";
import type { CompletionClient } from "../src/providers.js";

describe("condition ablation", () => {
  it("computes local heuristic impact percentages", async () => {
    const prompt = "- Use TypeScript\n- Return JSON";
    const response = '{"lang": "TypeScript"}';
    const segments = segmentResponse(response);
    const conditions = evaluateConditions(extractConditions(prompt), response, segments);

    const result = await runConditionAblation({
      prompt,
      response,
      conditions,
      mode: "local",
      availableProviders: [],
    });

    expect(result.method).toBe("local_heuristic");
    expect(result.entries).toHaveLength(2);
    const sum = result.entries.reduce((acc, e) => acc + e.impactPct, 0);
    expect(sum).toBeGreaterThanOrEqual(99);
    expect(sum).toBeLessThanOrEqual(101);
  });

  it("runs mocked LLM leave-one-out ablation", async () => {
    const prompt = "- Write in TypeScript\n- Include retry logic";
    const response = "TypeScript function with exponential retry logic.";
    const segments = segmentResponse(response);
    const conditions = evaluateConditions(extractConditions(prompt), response, segments);

    const mockClient: CompletionClient = async ({ user }) => {
      if (!user.includes("retry")) {
        return "TypeScript function without backoff.";
      }

      return "Python script with exponential retry logic.";
    };

    const result = await runConditionAblation({
      prompt,
      response,
      conditions,
      mode: "llm",
      availableProviders: ["openai"],
      client: mockClient,
    });

    expect(result.method).toBe("llm_leave_one_out");
    expect(result.modelUsed).toBe("GPT-4o mini");
    expect(result.entries).toHaveLength(2);
    expect(result.entries.every((e) => e.impactPct >= 0 && e.impactPct <= 100)).toBe(true);
  });

  it("supports Anthropic-only provider configuration for live LLM ablation", async () => {
    const prompt = "- Use TypeScript\n- Return JSON";
    const response = '{"lang": "TypeScript"}';
    const segments = segmentResponse(response);
    const conditions = evaluateConditions(extractConditions(prompt), response, segments);

    const result = await runConditionAblation({
      prompt,
      response,
      conditions,
      mode: "llm",
      availableProviders: ["anthropic"],
      client: async () => "Plain text fallback",
    });

    expect(result.method).toBe("llm_leave_one_out");
    expect(result.modelUsed).toContain("Claude");
  });

  it("reports explicit fallback reason when llm mode has no API keys", async () => {
    const prompt = "- Return JSON";
    const response = "{}";
    const conditions = evaluateConditions(extractConditions(prompt), response, segmentResponse(response));

    const result = await runConditionAblation({
      prompt,
      response,
      conditions,
      mode: "llm",
      availableProviders: [],
    });

    expect(result.method).toBe("local_heuristic");
    expect(result.note).toContain("LLM mode requested");
  });

  it("handles empty conditions and divergence helpers", async () => {
    const empty = await runConditionAblation({
      prompt: "",
      response: "",
      conditions: [],
    });

    expect(empty.entries).toEqual([]);
    expect(computeTokenDivergence("alpha beta", "alpha beta")).toBe(0);
    expect(computeTokenDivergence("alpha beta", "gamma delta")).toBe(1);
    expect(removeConditionFromPrompt("A\nB", "B")).toBe("A");
  });
});
