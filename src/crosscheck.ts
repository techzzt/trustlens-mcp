import { resolveTargets } from "./presets.js";
import {
  callProviderCompletion,
  getAvailableProviders,
  type CompletionClient,
} from "./providers.js";
import { toSafeErrorMessage } from "./security.js";
import type {
  CrossCheckResult,
  DisputedSegment,
  ModelTarget,
  ModelVerdict,
  PresetId,
  ProviderId,
  ResponseSegment,
} from "./types.js";

// Parsed single-model review payload
interface ParsedModelReview {
  disputes: Array<{
    segmentId: string;
    verdict: "agree" | "dispute" | "uncertain";
    note: string;
  }>;
}

// Cross-check execution options
export interface CrossCheckOptions {
  prompt: string;
  response: string;
  segments: ResponseSegment[];
  preset: PresetId;
  customModels?: string[];
  availableProviders?: ProviderId[];
  client?: CompletionClient;
}

// System prompt for JSON sentence verification
const CROSSCHECK_SYSTEM_PROMPT = [
  "You are a strict factuality and consistency reviewer.",
  "Inspect each numbered segment of the assistant response against the user prompt.",
  "Return ONLY valid JSON with shape:",
  '{"disputes":[{"segmentId":"s1","verdict":"dispute","note":"short reason"}]}',
  'Valid verdicts: "agree", "dispute", "uncertain".',
  "Only flag segments with genuine factual, logical, or accuracy concerns.",
].join("\n");

// Run multi-model cross-check
export async function runCrossCheck(options: CrossCheckOptions): Promise<CrossCheckResult> {
  const availableProviders = options.availableProviders ?? getAvailableProviders();
  const client = options.client ?? ((req) => callProviderCompletion(req));
  const targets = resolveTargets(options.preset, availableProviders, options.customModels);

  if (targets.length === 0) {
    return {
      preset: options.preset,
      modelsQueried: [],
      modelsSkipped: [],
      disputes: [],
      agreementScore: null,
      note: "No models selected. Choose a preset or supply custom model IDs.",
    };
  }

  const runnable: ModelTarget[] = [];
  const skipped: Array<{ model: string; reason: string }> = [];

  for (const target of targets) {
    if (!availableProviders.includes(target.provider)) {
      skipped.push({
        model: target.label,
        reason: `${target.provider.toUpperCase()} API key not configured`,
      });
      continue;
    }

    runnable.push(target);
  }

  if (runnable.length === 0) {
    return {
      preset: options.preset,
      modelsQueried: [],
      modelsSkipped: skipped,
      disputes: [],
      agreementScore: null,
      note: "Configure OPENROUTER_API_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY, or GEMINI_API_KEY to run live cross-checking.",
    };
  }

  const userPayload = buildCrossCheckUserPrompt(options.prompt, options.segments);
  const perModelVerdicts = new Map<string, ModelVerdict[]>();
  const queried: string[] = [];

  const settled = await Promise.allSettled(
    runnable.map(async (target) => {
      const raw = await client({
        target,
        system: CROSSCHECK_SYSTEM_PROMPT,
        user: userPayload,
        maxTokens: 900,
      });

      return { target, parsed: parseModelReview(raw) };
    }),
  );

  for (let i = 0; i < settled.length; i += 1) {
    const outcome = settled[i];
    const target = runnable[i];

    if (!outcome || !target) {
      continue;
    }

    if (outcome.status === "rejected") {
      skipped.push({
        model: target.label,
        reason: toSafeErrorMessage(outcome.reason),
      });
      continue;
    }

    queried.push(target.label);

    for (const item of outcome.value.parsed.disputes) {
      const existing = perModelVerdicts.get(item.segmentId) ?? [];
      existing.push({
        model: target.label,
        family: target.family,
        verdict: item.verdict,
        note: item.note.slice(0, 200),
      });
      perModelVerdicts.set(item.segmentId, existing);
    }
  }

  const segmentMap = new Map(options.segments.map((seg) => [seg.id, seg]));
  const disputes: DisputedSegment[] = [];
  let disputeIndex = 1;

  // Clear previous dispute links
  for (const seg of options.segments) {
    seg.disputeId = null;
  }

  for (const [segmentId, verdicts] of perModelVerdicts.entries()) {
    const segment = segmentMap.get(segmentId);

    if (!segment) {
      continue;
    }

    const disputedVerdicts = verdicts.filter((v) => v.verdict !== "agree");

    if (disputedVerdicts.length === 0) {
      continue;
    }

    const disputeId = `d${disputeIndex}`;
    disputeIndex += 1;

    const totalModels = Math.max(queried.length, 1);
    const ratio = Number((disputedVerdicts.length / totalModels).toFixed(2));
    const summary = disputedVerdicts
      .map((v) => `${v.model}: ${v.note}`)
      .join(" | ")
      .slice(0, 360);

    segment.disputeId = disputeId;

    disputes.push({
      id: disputeId,
      segmentId,
      excerpt: segment.text,
      summary,
      disagreementRatio: ratio,
      verdicts,
    });
  }

  const totalSegments = Math.max(options.segments.length, 1);
  const agreementScore =
    queried.length > 0
      ? Math.max(0, Math.round(((totalSegments - disputes.length) / totalSegments) * 100))
      : null;

  return {
    preset: options.preset,
    modelsQueried: queried,
    modelsSkipped: skipped,
    disputes,
    agreementScore,
    note:
      queried.length > 0
        ? `Cross-checked across ${queried.length} model(s); ${disputes.length} disputed sentence(s).`
        : "All selected model requests failed.",
  };
}

// Build numbered segment payload for reviewers
function buildCrossCheckUserPrompt(prompt: string, segments: ResponseSegment[]): string {
  const numbered = segments.map((seg) => `[${seg.id}] ${seg.text}`).join("\n");
  return `User Prompt:\n${prompt}\n\nAssistant Segments:\n${numbered}`;
}

// Extract JSON review safely from model output
export function parseModelReview(raw: string): ParsedModelReview {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced?.[1] ?? raw;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");

  if (start === -1 || end === -1 || end <= start) {
    return { disputes: [] };
  }

  try {
    const parsed = JSON.parse(candidate.slice(start, end + 1)) as {
      disputes?: unknown[];
    };

    if (!Array.isArray(parsed.disputes)) {
      return { disputes: [] };
    }

    const disputes: ParsedModelReview["disputes"] = [];

    for (const entry of parsed.disputes) {
      if (!entry || typeof entry !== "object") {
        continue;
      }

      const record = entry as Record<string, unknown>;
      const segmentId = typeof record.segmentId === "string" ? record.segmentId.trim() : "";
      const note = typeof record.note === "string" ? record.note.trim() : "";
      const rawVerdict = typeof record.verdict === "string" ? record.verdict.toLowerCase() : "dispute";
      const verdict: "agree" | "dispute" | "uncertain" =
        rawVerdict === "agree" || rawVerdict === "uncertain" ? rawVerdict : "dispute";

      if (segmentId && note) {
        disputes.push({ segmentId, verdict, note });
      }
    }

    return { disputes };
  } catch {
    return { disputes: [] };
  }
}
