import { describe, expect, it } from "vitest";
import {
  attachMissedLinks,
  evaluateConditions,
  extractConditions,
  segmentResponse,
} from "../src/audit.js";

describe("audit engine", () => {
  it("extracts bulleted and numbered conditions", () => {
    const prompt = [
      "- Return valid JSON",
      "2. Keep under 50 words",
      "* Do not use deprecated APIs",
    ].join("\n");

    const conditions = extractConditions(prompt);
    expect(conditions).toEqual([
      "Return valid JSON",
      "Keep under 50 words",
      "Do not use deprecated APIs",
    ]);
  });

  it("uses pre-supplied conditions when provided", () => {
    const conditions = extractConditions("ignored prompt", [
      "Use TypeScript",
      "Use TypeScript",
      "  Avoid external deps  ",
    ]);

    expect(conditions).toEqual(["Use TypeScript", "Avoid external deps"]);
  });

  it("handles empty prompt and empty response gracefully", () => {
    expect(extractConditions("   ")).toEqual([]);
    expect(segmentResponse("")).toEqual([]);

    const evaluated = evaluateConditions(["Include JSON"], "", []);
    expect(evaluated[0]?.status).toBe("missed");
  });

  it("flags missed word limit, JSON, and prohibition conditions", () => {
    const prompt = [
      "- Return JSON",
      "- Under 5 words",
      "- Do not mention legacy",
    ].join("\n");

    const response = "This plain sentence mentions legacy tooling and has way too many words.";
    const segments = segmentResponse(response);
    const conditions = extractConditions(prompt);
    const evaluated = evaluateConditions(conditions, response, segments);
    attachMissedLinks(evaluated, segments);

    expect(evaluated.map((c) => c.status)).toEqual(["missed", "missed", "missed"]);
    expect(segments[0]?.missedConditionIds.length).toBeGreaterThan(0);
  });

  it("marks satisfied conditions cleanly", () => {
    const prompt = [
      "- Return JSON",
      "- Under 20 words",
      "- Do not mention secret",
    ].join("\n");

    const response = '{"ok": true, "summary": "Clean output"}';
    const segments = segmentResponse(response);
    const evaluated = evaluateConditions(extractConditions(prompt), response, segments);
    attachMissedLinks(evaluated, segments);

    expect(evaluated.map((c) => c.status)).toEqual(["satisfied", "satisfied", "satisfied"]);
    expect(segments[0]?.missedConditionIds).toEqual([]);
  });

  it("avoids substring false positives and preserves exact violating segments for negations", () => {
    const safeSegments = segmentResponse("Use const for every variable.");
    const safeEval = evaluateConditions(["Do not use var"], "Use const for every variable.", safeSegments);
    expect(safeEval[0]?.status).toBe("satisfied");

    const violationResponse = "Summary is ready. Never call eval() directly.";
    const violationSegments = segmentResponse(violationResponse);
    const violationEval = evaluateConditions(
      ["Do not use eval in the summary"],
      violationResponse,
      violationSegments,
    );
    attachMissedLinks(violationEval, violationSegments);

    expect(violationEval[0]?.status).toBe("missed");
    expect(violationEval[0]?.matchedSegmentIds).toEqual(["s2"]);
    expect(violationSegments[0]?.missedConditionIds).toEqual([]);
    expect(violationSegments[1]?.missedConditionIds).toEqual(["c1"]);
  });
});
