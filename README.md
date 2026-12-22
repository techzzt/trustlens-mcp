# TrustLens MCP

Check whether an AI answer actually followed your prompt, without leaving your chat.

TrustLens is an open-source MCP server, inline UI and `/trustlens` skill. Run it on any prompt and answer to see:
- which of your conditions the answer missed
- which sentences other model families disagree with
- how much each condition actually changed the answer

<!-- Add a screenshot or GIF of the inline UI here, e.g. docs/demo.gif -->

[Quick start](#quick-start) · [What it checks](#what-it-checks) · [Example](#example) · [Setup for other clients](#setup-for-other-clients) · [Security](#security-and-privacy)

## Quick start

Needs Node.js 18+. Works with no API keys for the basic audit.

### 1. Build

```bash
git clone https://github.com/techzzt/trustlens-mcp.git
cd trustlens-mcp
npm install && npm run build
```

### 2. Connect to Claude Code

```bash
claude mcp add trustlens -- node /absolute/path/to/trustlens-mcp/dist/src/index.js
mkdir -p ~/.claude/skills/trustlens
cp skills/trustlens/SKILL.md ~/.claude/skills/trustlens/SKILL.md
```

On Windows, write the path with forward slashes: `C:/path/to/trustlens-mcp/dist/src/index.js`.

### 3. Use it

```text
/trustlens
```

This audits the latest answer. To check more deeply, ask `"Run cross-check with the balanced preset"` or `"Run ablation"`, or click **Cross-check** / **Impact test** in the inline UI.

## What it checks

| Problem | What TrustLens does | Tool | Cost |
| :--- | :--- | :--- | :--- |
| The answer quietly drops one of your conditions | Lists your conditions and marks each one `PASS` or `MISSED` | `trustlens_audit` | Local, no key |
| One model's confident tone hides real uncertainty | Asks models from other labs and flags sentences they dispute | `trustlens_crosscheck` | On demand, API key |
| Asking the model "what mattered?" gives unreliable self-reports | Removes each condition one at a time and measures how much the answer changes | `trustlens_ablation` | On demand, key optional |

### How results look

Ordinary text stays uncolored. Only two cues appear, so problems stand out:

| Cue | Meaning |
| :--- | :--- |
| Dashed rose underline | A condition from your prompt was missed |
| Amber underline | Other model families disagree with this sentence |
| Hover on a condition | Highlights the parts of the answer it maps to |

Hosts that support MCP Apps show this inline. CLI and text-only hosts get the same result as Markdown.

## Example

> "Recommend a backend stack for a 2-person startup launching an MVP in 3 months. We need real-time chat and file uploads, want to stay under $40/mo, and include a free-tier comparison table."

*The outputs below are illustrative.*

### 1. Audit (`/trustlens`)

```markdown
- [PASS] 2-person startup · 3-month MVP
- [PASS] Real-time chat and file uploads
- [PASS] Under $40 per month
- [MISSED] Free-tier comparison table — no table in the reply
```

### 2. Cross-check (`balanced` preset)

```markdown
"This setup comfortably stays under $40/month for your first 1,000 active users." [DISPUTED]
- OpenAI model: Vercel Pro ($20) + Supabase Pro ($25) = $45/month, above the limit.
```

### 3. Impact test (`trustlens_ablation`)

| Condition | Impact | What changed when removed |
| :--- | :---: | :--- |
| Real-time chat + file uploads | 85% | Realtime and storage advice disappeared |
| 2-person startup · 3-month MVP | 74% | Shifted to Kubernetes and microservices |
| Under $40 per month | 62% | Recommended managed AWS RDS ($120+/month) |
| Free-tier comparison table | 4% | Almost no change, so the model was ignoring it |

## API keys (optional)

| You want | Set |
| :--- | :--- |
| Local audit and local impact estimate only | Nothing |
| Cross-check and live ablation across labs | One `OPENROUTER_API_KEY` (recommended) |
| Use your own provider keys | `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY` |

### Cross-check presets

The available models adapt to the keys you set.

| Preset | Models | Best for |
| :--- | :--- | :--- |
| `fast_free` | Fast or free-tier models (Gemini Flash, Llama, Claude Haiku) | Quick, low-cost checks |
| `balanced` | One mid-tier model each from OpenAI, Anthropic and Google | Everyday use |
| `deep_pro` | Frontier models (GPT-4o, Claude Sonnet, Gemini Pro) | High-stakes decisions |
| `custom` | Up to 6 model IDs you choose | Your own comparison |

## Setup for other clients

<details>
<summary><b>Claude Desktop</b></summary>

Open the config file:
- macOS: `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows: `%APPDATA%\Claude\claude_desktop_config.json`

Add this, then restart Claude Desktop:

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

</details>

<details>
<summary><b>Cursor, Antigravity, Codex</b></summary>

1. Add the same `mcpServers.trustlens` block to the client's MCP config (for example `.cursor/mcp.json`).
2. Copy `skills/trustlens/SKILL.md` to `~/.agents/skills/trustlens/SKILL.md` so `/trustlens` works in every conversation.

</details>

## Security and privacy

- **No hardcoded secrets.** Keys come only from environment variables. `.gitignore` blocks `.env`, `*.key` and `*.pem`.
- **Keys never leak into output.** API keys and bearer tokens are removed from error messages.
- **Safe custom endpoints.** `*_BASE_URL` overrides accept public `https://` hosts only. Private, loopback and metadata addresses are blocked (`src/security.ts`).
- **XSS-safe UI.** The inline UI builds every element with `textContent`, never dynamic `innerHTML`, under a strict `default-src 'none'` CSP.

## Limitations

- Disagreement between models is a signal to check, not proof that a sentence is wrong.
- Without an API key, the impact test uses a local estimate rather than rerunning the model.
- Condition extraction works best on explicit constraints (numbers, formats, must/must-not).

## License

MIT. See [LICENSE](./LICENSE).
