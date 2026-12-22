import net from "node:net";

// Input size ceilings
export const MAX_PROMPT_CHARS = 24_000;
export const MAX_RESPONSE_CHARS = 48_000;
export const MAX_CONDITIONS = 24;
export const MAX_CUSTOM_MODELS = 6;
export const MAX_ABLATION_LLM_CALLS = 8;
export const FETCH_TIMEOUT_MS = 25_000;

// Secret token patterns
const SECRET_PATTERNS: RegExp[] = [
  /Bearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /\bsk-(?:proj-|ant-|or-)?[A-Za-z0-9_-]{12,}\b/g,
  /\bAIza[0-9A-Za-z_-]{20,}\b/g,
  /([?&](?:key|api_key|token|access_token)=)[^&\s]+/gi,
];

// Private IPv4 check
function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);

  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }

  const [a, b] = parts as [number, number, number, number];

  if (a === 0 || a === 10 || a === 127) {
    return true;
  }

  if (a === 169 && b === 254) {
    return true;
  }

  if (a === 172 && b >= 16 && b <= 31) {
    return true;
  }

  if (a === 192 && b === 168) {
    return true;
  }

  if (a === 100 && b >= 64 && b <= 127) {
    return true;
  }

  return false;
}

// Private IPv6 check
function isPrivateIpv6(ip: string): boolean {
  const normalized = ip.toLowerCase();

  if (normalized === "::1" || normalized === "::") {
    return true;
  }

  if (normalized.startsWith("fc") || normalized.startsWith("fd")) {
    return true;
  }

  if (
    normalized.startsWith("fe8") ||
    normalized.startsWith("fe9") ||
    normalized.startsWith("fea") ||
    normalized.startsWith("feb")
  ) {
    return true;
  }

  if (normalized.startsWith("::ffff:")) {
    const mapped = normalized.slice(7);
    return net.isIPv4(mapped) ? isPrivateIpv4(mapped) : true;
  }

  // NAT64 and discard prefixes
  if (
    normalized.startsWith("64:ff9b::") ||
    normalized.startsWith("64:ff9b:1::") ||
    normalized.startsWith("100::")
  ) {
    return true;
  }

  return false;
}

// Blocked hostnames
function isBlockedHostname(hostname: string): boolean {
  const lower = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.+$/, "");

  if (
    !lower ||
    lower === "localhost" ||
    lower.endsWith(".localhost") ||
    lower.endsWith(".local") ||
    lower.endsWith(".internal") ||
    lower === "metadata.google.internal"
  ) {
    return true;
  }

  if (net.isIPv4(lower)) {
    return isPrivateIpv4(lower);
  }

  if (net.isIPv6(lower)) {
    return isPrivateIpv6(lower);
  }

  return false;
}

// SSRF guard: public HTTPS endpoints only
export function assertSafePublicHttpsUrl(rawUrl: string): string {
  let parsed: URL;

  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error("Invalid endpoint URL");
  }

  if (parsed.protocol !== "https:") {
    throw new Error("Only HTTPS endpoints are permitted");
  }

  if (parsed.username || parsed.password) {
    throw new Error("Credentials in endpoint URL are forbidden");
  }

  if (parsed.search || parsed.hash) {
    throw new Error("Query strings and fragments are not permitted in base URLs");
  }

  if (!parsed.hostname || isBlockedHostname(parsed.hostname)) {
    throw new Error("Private or local endpoint hosts are blocked");
  }

  return parsed.toString().replace(/\/+$/, "");
}

// Redact API keys and tokens from text
export function redactSecrets(input: string, extraSecrets: string[] = []): string {
  let sanitized = input;

  for (const pattern of SECRET_PATTERNS) {
    sanitized = sanitized.replace(pattern, (match, prefix?: string) => {
      if (typeof prefix === "string" && prefix.startsWith("?")) {
        return `${prefix}[REDACTED]`;
      }

      if (typeof prefix === "string" && prefix.startsWith("&")) {
        return `${prefix}[REDACTED]`;
      }

      return "[REDACTED]";
    });
  }

  for (const secret of extraSecrets) {
    if (secret && secret.length >= 6) {
      sanitized = sanitized.split(secret).join("[REDACTED]");
    }
  }

  return sanitized;
}

// Bound text length safely
export function clampText(value: string, maxChars: number): string {
  const trimmed = value.trim();

  if (trimmed.length <= maxChars) {
    return trimmed;
  }

  return trimmed.slice(0, maxChars);
}

// Safe error message extraction
export function toSafeErrorMessage(err: unknown, extraSecrets: string[] = []): string {
  const raw = err instanceof Error ? err.message : String(err);
  return redactSecrets(raw, extraSecrets).slice(0, 240);
}
