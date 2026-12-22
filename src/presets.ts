import type { ModelTarget, PresetId, PresetSpec, ProviderId } from "./types.js";

// Diverse model-family presets
export const PRESET_SPECS: Record<Exclude<PresetId, "custom">, PresetSpec> = {
  fast_free: {
    id: "fast_free",
    label: "Fast / Free",
    description: "Low-cost cross-check across Gemini, Llama, and GPT mini families",
    models: [
      {
        id: "google/gemini-2.0-flash-exp:free",
        label: "Gemini 2.0 Flash",
        family: "Google Gemini",
        provider: "openrouter",
      },
      {
        id: "meta-llama/llama-3.3-70b-instruct:free",
        label: "Llama 3.3 70B",
        family: "Meta Llama",
        provider: "openrouter",
      },
      {
        id: "gpt-4o-mini",
        label: "GPT-4o mini",
        family: "OpenAI",
        provider: "openai",
      },
      {
        id: "gemini-2.0-flash",
        label: "Gemini 2.0 Flash (Direct)",
        family: "Google Gemini",
        provider: "gemini",
      },
      {
        id: "claude-3-5-haiku-latest",
        label: "Claude 3.5 Haiku (Direct)",
        family: "Anthropic",
        provider: "anthropic",
      },
    ],
  },

  balanced: {
    id: "balanced",
    label: "Balanced",
    description: "Balanced cross-check across OpenAI, Anthropic, and Google families",
    models: [
      {
        id: "openai/gpt-4o-mini",
        label: "GPT-4o mini",
        family: "OpenAI",
        provider: "openrouter",
      },
      {
        id: "anthropic/claude-3.5-haiku",
        label: "Claude 3.5 Haiku",
        family: "Anthropic",
        provider: "openrouter",
      },
      {
        id: "google/gemini-2.5-flash",
        label: "Gemini 2.5 Flash",
        family: "Google Gemini",
        provider: "openrouter",
      },
      {
        id: "gpt-4o-mini",
        label: "GPT-4o mini (Direct)",
        family: "OpenAI",
        provider: "openai",
      },
      {
        id: "claude-3-5-haiku-latest",
        label: "Claude 3.5 Haiku (Direct)",
        family: "Anthropic",
        provider: "anthropic",
      },
      {
        id: "gemini-2.5-flash",
        label: "Gemini 2.5 Flash (Direct)",
        family: "Google Gemini",
        provider: "gemini",
      },
    ],
  },

  deep_pro: {
    id: "deep_pro",
    label: "Deep / Pro",
    description: "High-rigor cross-check across frontier OpenAI, Anthropic, and Google models",
    models: [
      {
        id: "openai/gpt-4.1",
        label: "GPT-4.1",
        family: "OpenAI",
        provider: "openrouter",
      },
      {
        id: "anthropic/claude-sonnet-4",
        label: "Claude Sonnet 4",
        family: "Anthropic",
        provider: "openrouter",
      },
      {
        id: "google/gemini-2.5-pro",
        label: "Gemini 2.5 Pro",
        family: "Google Gemini",
        provider: "openrouter",
      },
      {
        id: "gpt-4.1",
        label: "GPT-4.1 (Direct)",
        family: "OpenAI",
        provider: "openai",
      },
      {
        id: "claude-sonnet-4-20250514",
        label: "Claude Sonnet 4 (Direct)",
        family: "Anthropic",
        provider: "anthropic",
      },
      {
        id: "gemini-2.5-pro",
        label: "Gemini 2.5 Pro (Direct)",
        family: "Google Gemini",
        provider: "gemini",
      },
    ],
  },
};

// Public preset summary list
export function listPresetSummaries(): Array<{
  id: PresetId;
  label: string;
  description: string;
}> {
  return [
    {
      id: "fast_free",
      label: PRESET_SPECS.fast_free.label,
      description: PRESET_SPECS.fast_free.description,
    },
    {
      id: "balanced",
      label: PRESET_SPECS.balanced.label,
      description: PRESET_SPECS.balanced.description,
    },
    {
      id: "deep_pro",
      label: PRESET_SPECS.deep_pro.label,
      description: PRESET_SPECS.deep_pro.description,
    },
    {
      id: "custom",
      label: "Custom",
      description: "Comma-separated custom model IDs",
    },
  ];
}

// Infer provider and family from custom model ID
export function parseCustomModelTarget(
  rawId: string,
  availableProviders: ProviderId[],
): ModelTarget {
  const id = rawId.trim();
  const lower = id.toLowerCase();

  if (id.includes("/")) {
    const [prefix] = id.split("/");
    return {
      id,
      label: id,
      family: prefix ?? "OpenRouter",
      provider: "openrouter",
    };
  }

  if (lower.startsWith("claude")) {
    return {
      id,
      label: id,
      family: "Anthropic",
      provider: availableProviders.includes("anthropic") ? "anthropic" : "openrouter",
    };
  }

  if (lower.startsWith("gemini")) {
    return {
      id,
      label: id,
      family: "Google Gemini",
      provider: availableProviders.includes("gemini") ? "gemini" : "openrouter",
    };
  }

  if (lower.startsWith("gpt") || lower.startsWith("o1") || lower.startsWith("o3") || lower.startsWith("o4")) {
    return {
      id,
      label: id,
      family: "OpenAI",
      provider: availableProviders.includes("openai") ? "openai" : "openrouter",
    };
  }

  return {
    id,
    label: id,
    family: "Custom",
    provider: availableProviders[0] ?? "openrouter",
  };
}

// Resolve deduplicated diverse-family targets
export function resolveTargets(
  preset: PresetId,
  availableProviders: ProviderId[],
  customModels: string[] = [],
): ModelTarget[] {
  if (preset === "custom") {
    const seen = new Set<string>();
    const unique: string[] = [];

    for (const raw of customModels) {
      const cleaned = raw.trim();
      const key = cleaned.toLowerCase();

      if (cleaned && !seen.has(key)) {
        seen.add(key);
        unique.push(cleaned);
      }
    }

    return unique
      .slice(0, 6)
      .map((item) => parseCustomModelTarget(item, availableProviders));
  }

  const candidates = PRESET_SPECS[preset].models;
  const preferred: ModelTarget[] = [];
  const seenFamilies = new Set<string>();

  for (const candidate of candidates) {
    if (!availableProviders.includes(candidate.provider)) {
      continue;
    }

    if (seenFamilies.has(candidate.family)) {
      continue;
    }

    seenFamilies.add(candidate.family);
    preferred.push(candidate);
  }

  if (preferred.length > 0) {
    return preferred;
  }

  // Fallback list for skipped-model reporting when unconfigured
  const fallback: ModelTarget[] = [];

  for (const candidate of candidates) {
    if (seenFamilies.has(candidate.family)) {
      continue;
    }

    seenFamilies.add(candidate.family);
    fallback.push(candidate);
  }

  return fallback;
}
