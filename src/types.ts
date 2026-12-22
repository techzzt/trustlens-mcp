// Provider identifiers
export type ProviderId = "openrouter" | "openai" | "anthropic" | "gemini";

// Cross-check preset names
export type PresetId = "fast_free" | "balanced" | "deep_pro" | "custom";

// Condition evaluation status
export type ConditionStatus = "satisfied" | "missed";

// Single extracted prompt condition
export interface AuditCondition {
  id: string;
  text: string;
  status: ConditionStatus;
  evidence: string | null;
  matchedSegmentIds: string[];
  impactPct?: number;
}

// Response sentence segment
export interface ResponseSegment {
  id: string;
  text: string;
  missedConditionIds: string[];
  disputeId: string | null;
}

// Individual model verdict on a disputed sentence
export interface ModelVerdict {
  model: string;
  family: string;
  verdict: "agree" | "dispute" | "uncertain";
  note: string;
}

// Disputed sentence record
export interface DisputedSegment {
  id: string;
  segmentId: string;
  excerpt: string;
  summary: string;
  disagreementRatio: number;
  verdicts: ModelVerdict[];
}

// Cross-check model target
export interface ModelTarget {
  id: string;
  label: string;
  family: string;
  provider: ProviderId;
}

// Cross-check preset metadata
export interface PresetSpec {
  id: Exclude<PresetId, "custom">;
  label: string;
  description: string;
  models: ModelTarget[];
}

// Cross-check execution result
export interface CrossCheckResult {
  preset: PresetId;
  modelsQueried: string[];
  modelsSkipped: Array<{ model: string; reason: string }>;
  disputes: DisputedSegment[];
  agreementScore: number | null;
  note: string;
}

// Single condition ablation entry
export interface AblationEntry {
  conditionId: string;
  conditionText: string;
  impactPct: number;
  method: "llm_leave_one_out" | "local_heuristic";
  note: string;
}

// Ablation execution result
export interface AblationResult {
  method: "llm_leave_one_out" | "local_heuristic";
  modelUsed: string | null;
  entries: AblationEntry[];
  note: string;
}

// Full TrustLens audit payload
export interface AuditRecord {
  auditId: string;
  createdAt: string;
  prompt: string;
  response: string;
  conditions: AuditCondition[];
  segments: ResponseSegment[];
  disputes: DisputedSegment[];
  crossCheck: CrossCheckResult | null;
  ablation: AblationResult | null;
  availableProviders: ProviderId[];
  presets: Array<{ id: PresetId; label: string; description: string }>;
}
