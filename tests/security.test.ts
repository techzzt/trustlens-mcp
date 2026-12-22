import { describe, expect, it } from "vitest";
import {
  assertSafePublicHttpsUrl,
  clampText,
  redactSecrets,
  toSafeErrorMessage,
} from "../src/security.js";

describe("security guards", () => {
  it("allows standard public HTTPS API endpoints", () => {
    expect(assertSafePublicHttpsUrl("https://api.openai.com/v1/")).toBe(
      "https://api.openai.com/v1",
    );
    expect(assertSafePublicHttpsUrl("https://openrouter.ai/api/v1")).toBe(
      "https://openrouter.ai/api/v1",
    );
  });

  it("blocks non-HTTPS schemes, credentials, loopback, and private/metadata IPs", () => {
    const blocked = [
      "http://api.openai.com/v1",
      "file:///etc/passwd",
      "https://user:pass@api.openai.com/v1",
      "https://localhost:8080/v1",
      "https://127.0.0.1/v1",
      "https://10.0.0.5/v1",
      "https://172.16.0.1/v1",
      "https://192.168.1.1/v1",
      "https://169.254.169.254/latest/meta-data",
      "https://[::1]/v1",
      "https://[::ffff:127.0.0.1]/v1",
      "https://[64:ff9b::127.0.0.1]/v1",
      "https://[100::1]/v1",
      "https://0x7f000001/v1",
      "https://localhost./v1",
      "https://metadata.google.internal/computeMetadata/v1",
      "https://metadata.google.internal./computeMetadata/v1",
      "https://service.local./v1",
      "https://api.openai.com/v1?foo=bar",
      "https://api.openai.com/v1#frag",
      "not-a-url",
    ];

    for (const url of blocked) {
      expect(() => assertSafePublicHttpsUrl(url)).toThrow();
    }
  });

  it("redacts API keys, bearer tokens, and query tokens", () => {
    const leaked =
      "Failed with Bearer eyJhbGciOiJIUzI1NiJ9.payload and sk-ant-1234567890abcdef and ?key=AIzaSyD123456789012345678901";

    const clean = redactSecrets(leaked, ["custom-secret-token"]);
    expect(clean).not.toContain("eyJhbGciOiJIUzI1NiJ9");
    expect(clean).not.toContain("sk-ant-1234567890abcdef");
    expect(clean).not.toContain("AIzaSyD123456789012345678901");
    expect(clean).toContain("[REDACTED]");
  });

  it("sanitizes error objects and clamps oversized inputs", () => {
    const err = new Error("Auth failed for key my-super-secret-value");
    expect(toSafeErrorMessage(err, ["my-super-secret-value"])).toBe(
      "Auth failed for key [REDACTED]",
    );
    expect(clampText("  hello world  ", 5)).toBe("hello");
  });
});
