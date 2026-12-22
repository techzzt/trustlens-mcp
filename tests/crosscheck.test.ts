import { describe, expect, it } from "vitest";
import { segmentResponse } from "../src/audit.js";
import { parseModelReview, runCrossCheck } from "../src/crosscheck.js";
import { resolveTargets } from "../src/presets.js";
import type { CompletionClient } from "../src/providers.js";

describe("multi-model cross-check", () => {
  it("resolves diverse model families for presets", () => {
    const targets = resolveTargets("balanced", ["openrouter"]);
    const families = new Set(targets.map((t) => t.family));

    expect(targets.length).toBe(3);
    expect(families.size).toBe(3);
  });

  it("returns actionable setup note when no provider keys are configured", async () => {
    const segments = segmentResponse("Water boils at 100C at sea level.");
    const result = await runCrossCheck({
      prompt: "State the boiling point of water.",
      response: "Water boils at 100C at sea level.",
      segments,
      preset: "balanced",
      availableProviders: [],
    });

    expect(result.modelsQueried).toEqual([]);
    expect(result.modelsSkipped.length).toBeGreaterThan(0);
    expect(result.agreementScore).toBeNull();
  });

  it("aggregates disputes across mocked diverse models and tolerates partial failure", async () => {
    const response = "Paris is the capital of France. The Eiffel Tower is 900 meters tall.";
    const segments = segmentResponse(response);

    const mockClient: CompletionClient = async ({ target }) => {
      if (target.family === "Google Gemini") {
        throw new Error("Simulated timeout");
      }

      return JSON.stringify({
        disputes: [
          {
            segmentId: "s2",
            verdict: "dispute",
            note: "Eiffel Tower height is ~330m, not 900m.",
          },
        ],
      });
    };

    const result = await runCrossCheck({
      prompt: "Give two facts about Paris.",
      response,
      segments,
      preset: "balanced",
      availableProviders: ["openrouter"],
      client: mockClient,
    });

    expect(result.modelsQueried.length).toBe(2);
    expect(result.modelsSkipped.length).toBe(1);
    expect(result.disputes.length).toBe(1);
    expect(result.disputes[0]?.segmentId).toBe("s2");
    expect(result.disputes[0]?.disagreementRatio).toBe(1);
    expect(segments[1]?.disputeId).toBe("d1");
    expect(result.agreementScore).toBe(50);
  });

  it("deduplicates custom model targets case-insensitively", () => {
    const targets = resolveTargets("custom", ["openrouter"], [
      "openai/gpt-4o-mini",
      "OPENAI/GPT-4O-MINI",
      "anthropic/claude-3.5-haiku",
    ]);

    expect(targets).toHaveLength(2);
  });

  it("parses fenced JSON and ignores malformed payloads safely", () => {
    const fenced = '```json\n{"disputes":[{"segmentId":"s1","verdict":"uncertain","note":"Needs citation"}]}\n```';
    expect(parseModelReview(fenced).disputes).toHaveLength(1);
    expect(parseModelReview("not json at all").disputes).toEqual([]);
  });
});
