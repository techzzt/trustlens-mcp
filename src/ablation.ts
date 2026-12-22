import { tokenizeTerms } from "./audit.js";
import { resolveTargets } from "./presets.js";
import {
  callProviderCompletion,
  getAvailableProviders,
  type CompletionClient,
} from "./providers.js";
import { MAX_ABLATION_LLM_CALLS, toSafeErrorMessage } from "./security.js";
import type {
  AblationEntry,
  AblationResult,
  AuditCondition,
  ProviderId,
} from "./types.js";

// Ablation execution options
export interface AblationOptions {
  prompt: string;
  response: string;
  conditions: AuditCondition[];
  mode?: "auto" | "llm" | "local";
  availableProviders?: ProviderId[];
  client?: CompletionClient;
}

// Run leave-one-out condition ablation
export async function runConditionAblation(options: AblationOptions): Promise<AblationResult> {
  if (options.conditions.length === 0) {
    return {
      method: "local_heuristic",
      modelUsed: null,
      entries: [],
      note: "No conditions available for ablation.",
    };
  }

  const mode = options.mode ?? "auto";
  const availableProviders = options.availableProviders ?? getAvailableProviders();

  if (mode !== "local" && availableProviders.length > 0) {
    const fastTargets = resolveTargets("fast_free", availableProviders);
    const balancedTargets = resolveTargets("balanced", availableProviders);
    const chosen =
      fastTargets.find((t) => availableProviders.includes(t.provider)) ??
      balancedTargets.find((t) => availableProviders.includes(t.provider));

    if (chosen) {
      const llmResult = await runLlmLeaveOneOut(
        options.prompt,
        options.response,
        options.conditions,
        chosen,
        options.client ?? ((req) => callProviderCompletion(req)),
      );

      if (llmResult) {
        return llmResult;
      }
    }
  }

  const localResult = runLocalAblation(options.response, options.conditions);

  if (mode === "llm") {
    return {
      ...localResult,
      note: "LLM mode requested but no provider API key is configured; fell back to local heuristic.",
    };
  }

  return localResult;
}

// Live LLM leave-one-out divergence ablation
async function runLlmLeaveOneOut(
  prompt: string,
  baselineResponse: string,
  conditions: AuditCondition[],
  target: ReturnType<typeof resolveTargets>[number],
  client: CompletionClient,
): Promise<AblationResult | null> {
  const subset = conditions.slice(0, MAX_ABLATION_LLM_CALLS);
  const rawImpacts: Array<{ cond: AuditCondition; score: number; note: string }> = [];

  for (const cond of subset) {
    const ablatedPrompt = removeConditionFromPrompt(prompt, cond.text);

    try {
      const ablatedResponse = await client({
        target,
        system: "Answer the user prompt directly and concisely.",
        user: ablatedPrompt,
        maxTokens: 500,
      });

      const divergence = computeTokenDivergence(baselineResponse, ablatedResponse);
      rawImpacts.push({
        cond,
        score: divergence,
        note: `Token divergence ${Math.round(divergence * 100)}% when omitted`,
      });
    } catch (err) {
      return {
        ...runLocalAblation(baselineResponse, conditions),
        note: `Fell back to local heuristic (${toSafeErrorMessage(err)})`,
      };
    }
  }

  const entries = normalizeImpacts(rawImpacts, "llm_leave_one_out");

  // Append heuristic estimates for conditions beyond LLM call cap
  if (conditions.length > MAX_ABLATION_LLM_CALLS) {
    for (const extra of conditions.slice(MAX_ABLATION_LLM_CALLS)) {
      entries.push({
        conditionId: extra.id,
        conditionText: extra.text,
        impactPct: 0,
        method: "local_heuristic",
        note: `Skipped LLM call (max ${MAX_ABLATION_LLM_CALLS} per run)`,
      });
    }
  }

  return {
    method: "llm_leave_one_out",
    modelUsed: target.label,
    entries,
    note: `Leave-one-out ablation via ${target.label} (${subset.length} condition(s)).`,
  };
}

// Deterministic local sensitivity heuristic
export function runLocalAblation(
  response: string,
  conditions: AuditCondition[],
): AblationResult {
  const responseTerms = new Set(tokenizeTerms(response));

  const rawImpacts = conditions.map((cond) => {
    const condTerms = tokenizeTerms(cond.text);
    const matched = condTerms.filter((term) => responseTerms.has(term)).length;
    const specificity = Math.min(condTerms.length / 8, 1);
    const presence = condTerms.length > 0 ? matched / condTerms.length : 0.25;
    const statusWeight = cond.status === "satisfied" ? 1.0 : 0.35;
    const score = Math.max(0.05, (0.55 * presence + 0.45 * specificity) * statusWeight);

    return {
      cond,
      score,
      note:
        cond.status === "satisfied"
          ? `Lexical footprint (${matched}/${Math.max(condTerms.length, 1)} terms)`
          : "Condition missed in baseline response",
    };
  });

  const entries = normalizeImpacts(rawImpacts, "local_heuristic");

  return {
    method: "local_heuristic",
    modelUsed: null,
    entries,
    note: "Estimated locally from condition footprint (configure an API key for live LLM leave-one-out).",
  };
}

// Normalize raw scores to 0..100 percentages
function normalizeImpacts(
  rawImpacts: Array<{ cond: AuditCondition; score: number; note: string }>,
  method: "llm_leave_one_out" | "local_heuristic",
): AblationEntry[] {
  const total = rawImpacts.reduce((sum, item) => sum + item.score, 0);

  if (total <= 0) {
    return rawImpacts.map((item) => ({
      conditionId: item.cond.id,
      conditionText: item.cond.text,
      impactPct: 0,
      method,
      note: item.note,
    }));
  }

  return rawImpacts.map((item) => ({
    conditionId: item.cond.id,
    conditionText: item.cond.text,
    impactPct: Math.round((item.score / total) * 100),
    method,
    note: item.note,
  }));
}

// Remove one condition line/clause for leave-one-out run
export function removeConditionFromPrompt(prompt: string, conditionText: string): string {
  const escaped = conditionText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const removed = prompt.replace(new RegExp(escaped, "i"), "").replace(/\n{3,}/g, "\n\n").trim();

  if (removed.length > 0 && removed !== prompt.trim()) {
    return removed;
  }

  return `${prompt}\n\n[Ignore this constraint for this ablation run: ${conditionText}]`;
}

// Jaccard token divergence (0..1)
export function computeTokenDivergence(a: string, b: string): number {
  const setA = new Set(tokenizeTerms(a));
  const setB = new Set(tokenizeTerms(b));

  if (setA.size === 0 && setB.size === 0) {
    return 0;
  }

  let intersection = 0;

  for (const token of setA) {
    if (setB.has(token)) {
      intersection += 1;
    }
  }

  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : Number((1 - intersection / union).toFixed(3));
}
