import { describe, expect, it } from "vitest";
import {
  formatAblationMarkdown,
  formatAuditMarkdown,
  formatCrossCheckMarkdown,
} from "../src/format.js";
import type { AuditRecord } from "../src/types.js";

describe("markdown fallback formatter", () => {
  it("formats audit, cross-check, and ablation summaries cleanly", () => {
    const record: AuditRecord = {
      auditId: "tl_test01",
      createdAt: "2026-01-01T00:00:00.000Z",
      prompt: "- Return JSON",
      response: "Plain text",
      conditions: [
        {
          id: "c1",
          text: "Return JSON",
          status: "missed",
          evidence: "No JSON structure found",
          matchedSegmentIds: ["s1"],
          impactPct: 100,
        },
      ],
      segments: [
        {
          id: "s1",
          text: "Plain text",
          missedConditionIds: ["c1"],
          disputeId: "d1",
        },
      ],
      disputes: [
        {
          id: "d1",
          segmentId: "s1",
          excerpt: "Plain text",
          summary: "GPT-4o mini: Missing JSON",
          disagreementRatio: 0.5,
          verdicts: [
            {
              model: "GPT-4o mini",
              family: "OpenAI",
              verdict: "dispute",
              note: "Missing JSON",
            },
          ],
        },
      ],
      crossCheck: {
        preset: "balanced",
        modelsQueried: ["GPT-4o mini"],
        modelsSkipped: [],
        disputes: [],
        agreementScore: 50,
        note: "Cross-checked across 1 model(s); 1 disputed sentence(s).",
      },
      ablation: {
        method: "local_heuristic",
        modelUsed: null,
        entries: [
          {
            conditionId: "c1",
            conditionText: "Return JSON",
            impactPct: 100,
            method: "local_heuristic",
            note: "Condition missed in baseline response",
          },
        ],
        note: "Estimated locally.",
      },
      availableProviders: [],
      presets: [],
    };

    const auditMd = formatAuditMarkdown(record);
    expect(auditMd).toContain("[MISSED]");
    expect(auditMd).toContain("impact: 100%");
    expect(auditMd).toContain("Disputed Sentences (1)");

    const crossMd = formatCrossCheckMarkdown("tl_test01", record.crossCheck!);
    expect(crossMd).toContain("Agreement score:** 50%");

    const ablationMd = formatAblationMarkdown("tl_test01", record.ablation!);
    expect(ablationMd).toContain("c1** (100%)");
  });
});
