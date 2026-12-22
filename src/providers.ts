import {
  FETCH_TIMEOUT_MS,
  assertSafePublicHttpsUrl,
  toSafeErrorMessage,
} from "./security.js";
import type { ModelTarget, ProviderId } from "./types.js";

// Default public provider base URLs
const DEFAULT_BASE_URLS: Record<ProviderId, string> = {
  openrouter: "https://openrouter.ai/api/v1",
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com/v1",
  gemini: "https://generativelanguage.googleapis.com/v1beta",
};

// Provider env key mapping
const PROVIDER_KEY_ENV: Record<ProviderId, string> = {
  openrouter: "OPENROUTER_API_KEY",
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  gemini: "GEMINI_API_KEY",
};

// Provider base URL env mapping
const PROVIDER_URL_ENV: Record<ProviderId, string> = {
  openrouter: "OPENROUTER_BASE_URL",
  openai: "OPENAI_BASE_URL",
  anthropic: "ANTHROPIC_BASE_URL",
  gemini: "GEMINI_BASE_URL",
};

// Completion request shape
export interface CompletionRequest {
  target: ModelTarget;
  system: string;
  user: string;
  maxTokens?: number;
}

// Injectable LLM completion function
export type CompletionClient = (req: CompletionRequest) => Promise<string>;

// Detect configured providers from env
export function getAvailableProviders(env: NodeJS.ProcessEnv = process.env): ProviderId[] {
  const providers: ProviderId[] = ["openrouter", "openai", "anthropic", "gemini"];
  return providers.filter((provider) => {
    const value = env[PROVIDER_KEY_ENV[provider]];
    return typeof value === "string" && value.trim().length > 0;
  });
}

// Collect configured secrets for redaction
function getConfiguredSecrets(env: NodeJS.ProcessEnv = process.env): string[] {
  return Object.values(PROVIDER_KEY_ENV)
    .map((key) => env[key]?.trim() ?? "")
    .filter((value) => value.length >= 6);
}

// Resolve validated public HTTPS base URL
export function resolveProviderBaseUrl(
  provider: ProviderId,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const override = env[PROVIDER_URL_ENV[provider]]?.trim();
  const candidate = override || DEFAULT_BASE_URLS[provider];
  return assertSafePublicHttpsUrl(candidate);
}

// Live multi-provider completion caller
export async function callProviderCompletion(
  req: CompletionRequest,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string> {
  const apiKey = env[PROVIDER_KEY_ENV[req.target.provider]]?.trim();

  if (!apiKey) {
    throw new Error(`Missing ${PROVIDER_KEY_ENV[req.target.provider]}`);
  }

  const baseUrl = resolveProviderBaseUrl(req.target.provider, env);
  const secrets = getConfiguredSecrets(env);
  const maxTokens = req.maxTokens ?? 900;

  try {
    if (req.target.provider === "openrouter" || req.target.provider === "openai") {
      return await callOpenAiCompatible(baseUrl, apiKey, req, maxTokens);
    }

    if (req.target.provider === "anthropic") {
      return await callAnthropic(baseUrl, apiKey, req, maxTokens);
    }

    return await callGemini(baseUrl, apiKey, req, maxTokens);
  } catch (err) {
    throw new Error(toSafeErrorMessage(err, secrets));
  }
}

// OpenAI / OpenRouter chat completions
async function callOpenAiCompatible(
  baseUrl: string,
  apiKey: string,
  req: CompletionRequest,
  maxTokens: number,
): Promise<string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Authorization: `Bearer ${apiKey}`,
  };

  if (req.target.provider === "openrouter") {
    headers["X-Title"] = "TrustLens MCP";
  }

  const response = await fetchWithTimeout(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      model: req.target.id,
      temperature: 0.1,
      max_tokens: maxTokens,
      messages: [
        { role: "system", content: req.system },
        { role: "user", content: req.user },
      ],
    }),
  });

  if (!response.ok) {
    throw new Error(`Provider HTTP ${response.status}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };

  const content = data.choices?.[0]?.message?.content;

  if (!content) {
    throw new Error("Empty completion response");
  }

  return content;
}

// Anthropic messages API
async function callAnthropic(
  baseUrl: string,
  apiKey: string,
  req: CompletionRequest,
  maxTokens: number,
): Promise<string> {
  const response = await fetchWithTimeout(`${baseUrl}/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": apiKey,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: req.target.id,
      max_tokens: maxTokens,
      temperature: 0.1,
      system: req.system,
      messages: [{ role: "user", content: req.user }],
    }),
  });

  if (!response.ok) {
    throw new Error(`Provider HTTP ${response.status}`);
  }

  const data = (await response.json()) as {
    content?: Array<{ type?: string; text?: string }>;
  };

  const text = data.content?.find((part) => part.type === "text")?.text;

  if (!text) {
    throw new Error("Empty Anthropic response");
  }

  return text;
}

// Google Gemini generateContent API
async function callGemini(
  baseUrl: string,
  apiKey: string,
  req: CompletionRequest,
  maxTokens: number,
): Promise<string> {
  const modelPath = encodeURIComponent(req.target.id);
  const response = await fetchWithTimeout(
    `${baseUrl}/models/${modelPath}:generateContent`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: req.system }] },
        contents: [{ role: "user", parts: [{ text: req.user }] }],
        generationConfig: {
          temperature: 0.1,
          maxOutputTokens: maxTokens,
        },
      }),
    },
  );

  if (!response.ok) {
    throw new Error(`Provider HTTP ${response.status}`);
  }

  const data = (await response.json()) as {
    candidates?: Array<{
      content?: { parts?: Array<{ text?: string; thought?: boolean }> };
    }>;
  };

  const parts = data.candidates?.[0]?.content?.parts ?? [];
  const text = parts
    .filter((part) => typeof part.text === "string" && !part.thought)
    .map((part) => part.text ?? "")
    .join("")
    .trim();

  if (!text) {
    throw new Error("Empty Gemini response");
  }

  return text;
}

// Fetch wrapper with abort timeout and redirect block
async function fetchWithTimeout(
  url: string,
  init: RequestInit,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  try {
    return await fetch(url, {
      ...init,
      redirect: "error",
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
}
