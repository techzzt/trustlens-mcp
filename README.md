# TrustLens MCP

Open-source MCP server, inline MCP App UI, and portable Agent Skill for auditing LLM responses against prompt conditions.

## Features

- **Condition Extraction & Audit (`trustlens_audit`)** — Breaks a user prompt into explicit bullet conditions and flags missed conditions against the assistant response.
- **On-Demand Multi-Model Cross-Check (`trustlens_crosscheck`)** — Cross-checks response sentences across diverse model families (OpenAI, Anthropic, Google Gemini, Meta Llama via OpenRouter or direct APIs) with presets:
  - `fast_free` — Fast / Free tier
  - `balanced` — Balanced mid-tier diverse families
  - `deep_pro` — Deep / Pro frontier models
  - `custom` — User-specified model IDs
- **On-Demand Leave-One-Out Ablation (`trustlens_ablation`)** — Measures each prompt condition's impact percentage (`%`) via live LLM leave-one-out divergence (when an API key is configured) or deterministic local sensitivity estimation.
- **Minimal Inline MCP App UI (`ui://trustlens/audit.html`)** — 2-color underline view inside MCP Apps-capable hosts:
  - Normal text: uncolored
  - Missed conditions: subtle dashed rose underline
  - Disputed sentences: subtle amber underline with model disagreement details
  - Hover linking between condition bullets and underlined response spans
  - Clean Markdown fallback for CLI and non-UI hosts
- **Slash Command & Agent Skill (`/trustlens`)** — Exposed as an MCP prompt (`trustlens`) and packaged as a portable Agent Skill (`skills/trustlens/SKILL.md`) for Claude Code, Cursor, Antigravity, and Codex.

## Quick Start

```bash
npm install
npm run build
npm test
```

## Configuration

Copy `.env.example` to `.env` (never commit `.env`) and configure any provider key you want for live cross-checking or LLM ablation:

```env
OPENROUTER_API_KEY=
OPENAI_API_KEY=
ANTHROPIC_API_KEY=
GEMINI_API_KEY=
```

Condition auditing and local ablation work with zero API keys configured.

## MCP Host Setup

Add `trustlens-mcp` to your MCP client configuration (Claude Desktop, Claude Code, Cursor, Antigravity, or Codex):

```json
{
  "mcpServers": {
    "trustlens": {
      "command": "node",
      "args": ["/absolute/path/to/trustlens-mcp/dist/src/index.js"],
      "env": {
        "OPENROUTER_API_KEY": ""
      }
    }
  }
}
```

### Agent Skill Setup

Copy `skills/trustlens/SKILL.md` into your agent's skills directory (for example, `~/.agents/skills/trustlens/SKILL.md` or `.claude/skills/trustlens/SKILL.md`) to enable `/trustlens` across hosts.

## Security

- **No hardcoded secrets or private endpoints**: All provider keys come exclusively from environment variables.
- **SSRF protection**: Optional `*_BASE_URL` overrides are restricted to public `https://` hosts; loopback, RFC1918 private ranges, link-local metadata endpoints, and embedded URL credentials are blocked.
- **Secret redaction**: API keys and bearer tokens are scrubbed from error messages before returning to the model or UI.
- **XSS-safe UI**: The MCP App UI constructs all DOM elements via `document.createElement` and `textContent` with zero dynamic `innerHTML` and runs under strict `default-src 'none'` CSP with no external network requests.

## License

MIT
