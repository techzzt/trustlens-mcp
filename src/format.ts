import type { AblationResult, AuditRecord, CrossCheckResult } from "./types.js";

// Markdown fallback for CLI / non-UI hosts
export function formatAuditMarkdown(record: AuditRecord): string {
  const missedCount = record.conditions.filter((c) => c.status === "missed").length;
  const totalCount = record.conditions.length;
  const lines: string[] = [];

  lines.push(`## TrustLens Audit (\`${record.auditId}\`)`);
  lines.push("");
  lines.push(
    `**Conditions:** ${totalCount - missedCount}/${totalCount} satisfied` +
      (missedCount > 0 ? ` · **${missedCount} missed**` : ""),
  );
  lines.push("");

  for (const cond of record.conditions) {
    const tag = cond.status === "missed" ? "[MISSED]" : "[PASS]";
    const impact = typeof cond.impactPct === "number" ? ` _(impact: ${cond.impactPct}%)_` : "";
    const evidence = cond.evidence ? ` — ${cond.evidence}` : "";
    lines.push(`- ${tag} **${cond.id}**: ${cond.text}${impact}${evidence}`);
  }

  if (record.disputes.length > 0) {
    lines.push("");
    lines.push(`### Disputed Sentences (${record.disputes.length})`);
    lines.push("");

    for (const dispute of record.disputes) {
      const pct = Math.round(dispute.disagreementRatio * 100);
      lines.push(`- **${dispute.segmentId}** (${pct}% disagreement): "${dispute.excerpt}"`);
      lines.push(`  - ${dispute.summary}`);
    }
  }

  if (record.crossCheck) {
    lines.push("");
    lines.push(formatCrossCheckSummaryLine(record.crossCheck));
  }

  if (record.ablation) {
    lines.push("");
    lines.push(formatAblationSummaryLine(record.ablation));
  }

  return lines.join("\n");
}

// Markdown summary for cross-check tool
export function formatCrossCheckMarkdown(
  auditId: string | null,
  result: CrossCheckResult,
): string {
  const lines: string[] = [];
  const suffix = auditId ? ` (\`${auditId}\`)` : "";

  lines.push(`## TrustLens Cross-Check${suffix}`);
  lines.push("");
  lines.push(`- **Preset:** ${result.preset}`);
  lines.push(
    `- **Models queried:** ${result.modelsQueried.length > 0 ? result.modelsQueried.join(", ") : "None"}`,
  );

  if (result.agreementScore !== null) {
    lines.push(`- **Agreement score:** ${result.agreementScore}%`);
  }

  lines.push(`- **Status:** ${result.note}`);

  if (result.disputes.length > 0) {
    lines.push("");
    lines.push("### Disputed Sentences");
    lines.push("");

    for (const dispute of result.disputes) {
      lines.push(`- **${dispute.segmentId}**: "${dispute.excerpt}"`);

      for (const verdict of dispute.verdicts) {
        lines.push(`  - ${verdict.model} (${verdict.verdict}): ${verdict.note}`);
      }
    }
  }

  if (result.modelsSkipped.length > 0) {
    lines.push("");
    lines.push("### Skipped Models");
    lines.push("");

    for (const item of result.modelsSkipped) {
      lines.push(`- ${item.model}: ${item.reason}`);
    }
  }

  return lines.join("\n");
}

// Markdown summary for ablation tool
export function formatAblationMarkdown(
  auditId: string | null,
  result: AblationResult,
): string {
  const lines: string[] = [];
  const suffix = auditId ? ` (\`${auditId}\`)` : "";

  lines.push(`## TrustLens Condition Ablation${suffix}`);
  lines.push("");
  lines.push(`- **Method:** ${result.method}`);

  if (result.modelUsed) {
    lines.push(`- **Model:** ${result.modelUsed}`);
  }

  lines.push(`- **Note:** ${result.note}`);

  if (result.entries.length > 0) {
    lines.push("");
    lines.push("### Condition Impact (%)");
    lines.push("");

    for (const entry of result.entries) {
      lines.push(
        `- **${entry.conditionId}** (${entry.impactPct}%): ${entry.conditionText} — ${entry.note}`,
      );
    }
  }

  return lines.join("\n");
}

// Compact cross-check footer line
function formatCrossCheckSummaryLine(result: CrossCheckResult): string {
  const score = result.agreementScore !== null ? ` · Agreement: ${result.agreementScore}%` : "";
  return `**Cross-Check (${result.preset}):** ${result.note}${score}`;
}

// Compact ablation footer line
function formatAblationSummaryLine(result: AblationResult): string {
  return `**Ablation (${result.method}):** ${result.note}`;
}
