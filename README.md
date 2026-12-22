# TrustLens MCP

> **Minimalist Trustworthy AI MCP Server, Inline MCP App UI, and `/trustlens` Agent Skill**
> Stop blindly trusting fluent LLM replies. Audit prompt conditions as a clean bullet list, flag missed constraints, cross-check disagreements across diverse model families, and measure real condition impact via leave-one-out ablation — right inside your chat.

---

## Why TrustLens?

Most LLM chat interfaces hide two critical failure modes behind fluent prose:

1. **Silent Constraint Drops** — You give 4 requirements, the model follows 3 and quietly ignores 1.
2. **Hidden Epistemic Uncertainty** — One model sounds 100% confident on a claim where other model families disagree or warn of caveats.

Instead of flooding your screen with noisy highlighters, **TrustLens** keeps normal (satisfied & agreed) text completely uncolored and surfaces only **two subtle visual signals**:

- **Missed condition (Input bullets)** — subtle dashed rose underline (`[MISSED]`)
- **Model disagreement (Answer sentences)** — subtle amber underline (`[DISPUTED]`) with hover/click disagreement details
- **Interactive hover linking** — gently connects each condition bullet to the exact answer spans it influenced

On hosts that support **MCP Apps** (inline HTML UI), TrustLens renders this minimal 2-color underline view directly inside the conversation. On CLI / text-only hosts (like terminal agents), it falls back cleanly to structured Markdown.

---

## How It Works

```mermaid
flowchart LR
    U["User invokes /trustlens"] --> A["trustlens_audit (Local, 0 API keys)"]
    A --> B["Bullet Conditions + Missed Flags"]
    B --> C{"Optional On-Demand Checks"}
    C -->|"Cross-check"| D["trustlens_crosscheck (Parallel multi-model)"]
    C -->|"Impact test"| E["trustlens_ablation (Leave-one-out %)"]
    D --> UI["Inline 2-Color MCP App UI / Markdown"]
    E --> UI
```

1. **Default Audit (`trustlens_audit`) — Fast & Zero API Key Required**
   - Splits the assistant response into sentence segments and extracts explicit conditions from the user prompt into a clean bullet list.
   - Marks each condition `satisfied` or `missed` and links each bullet to its supporting/violating sentences.
2. **On-Demand Multi-Model Cross-Check (`trustlens_crosscheck`)**
   - Triggered only when you ask (or click **Cross-check** in the inline UI) to keep token costs minimal.
   - Queries diverse model families in parallel (`OpenAI`, `Anthropic`, `Google Gemini`, `Meta Llama` via OpenRouter or direct provider keys) and flags sentences where models meaningfully disagree.
3. **On-Demand Leave-One-Out Ablation (`trustlens_ablation`)**
   - Removes each condition one by one (via live LLM calls when a key is set, or deterministic local sensitivity estimation without a key) and reports how much (`%`) the answer shifted.

---

## Walkthrough Example

### 1. Input Prompt
> *"Recommend a backend stack for a 2-person startup launching an MVP in 3 months. We need real-time chat and file uploads, want to stay under $40/mo, and include a free-tier comparison table."*

### 2. Run `/trustlens` → Condition Audit Output

```markdown
### Your Conditions
- [PASS] 2-person startup · 3-month MVP timeline
- [PASS] Real-time chat and file uploads required
- [PASS] Keep monthly hosting under $40
- [MISSED] Include a free-tier comparison table — No table was included in the reply.
```

*(In MCP Apps-capable hosts, the missed bullet appears with a subtle dashed rose underline, and hovering any bullet highlights the linked answer sentences below.)*

### 3. On-Demand Multi-Model Cross-Check (`preset: "balanced"`)

```markdown
### Disputed Sentences
> "Pair Next.js on Vercel with Supabase to handle auth, Postgres, and real-time chat."  **[DISPUTED]**
- **GPT-4o mini (OpenAI)**: Preferred Firebase Firestore for real-time chat reconnection and offline sync.
- **Gemini 2.5 Flash (Google)**: Warned high-concurrency chat may outgrow Supabase Realtime limits.

> "This setup comfortably stays under $40/month for your first 1,000 active users."  **[DISPUTED]**
- **GPT-4o mini (OpenAI)**: Vercel Pro ($20) + Supabase Pro ($25) totals $45/mo, slightly exceeding $40.
```

### 4. On-Demand Leave-One-Out Impact Test (`trustlens_ablation`)

| Condition | Impact (`%`) | What Changed When Removed |
| :--- | :---: | :--- |
| Real-time chat + file uploads | **85%** | Dropped Realtime and object storage recommendations |
| 2-person startup · 3-month MVP | **74%** | Shifted toward heavier Kubernetes / microservices |
| Monthly hosting under $40 | **62%** | Recommended managed AWS RDS Multi-AZ ($120+/mo) |
| Include a free-tier comparison table | **4%** | Output stayed 96% identical (confirms condition was ignored) |

---

## Model Presets

TrustLens groups **different model families** together by default so comparison isn't biased by a single lab's training data:

| Preset | Families / Tier | Best For |
| :--- | :--- | :--- |
| `fast_free` | Fast / Free-tier models (Gemini Flash, Llama, Claude Haiku) | Quick, low-cost checks |
| `balanced` | Mid-tier diverse trio (OpenAI + Anthropic + Google) | Everyday cross-checking |
| `deep_pro` | Frontier models (GPT-4o + Claude Sonnet + Gemini Pro) | High-stakes architecture & research |
| `custom` | Up to 6 user-specified model IDs | Custom comparisons |

Available targets automatically adapt to whichever API key(s) you configure.

---

## Installation & Setup

### 1. Clone & Build

```bash
git clone https://github.com/techzzt/trustlens-mcp.git
cd trustlens-mcp
npm install
npm run build
npm test
```

### 2. Configure Optional API Keys (BYOK)

Copy `.env.example` to `.env` (**never commit `.env`**).
- **Zero keys needed** for `trustlens_audit` and local ablation.
- Add **one `OPENROUTER_API_KEY`** (recommended — unlocks all model families) or any direct provider key (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`) for live cross-checking and LLM ablation.

### 3. Connect to Your MCP Host

Add `trustlens` to your MCP configuration (Claude Desktop, Claude Code, Cursor, Antigravity, or Codex):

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

### 4. Enable `/trustlens` as a Portable Agent Skill

Copy `skills/trustlens/SKILL.md` into your agent's skills directory (e.g., `~/.agents/skills/trustlens/SKILL.md` or `.claude/skills/trustlens/SKILL.md`) to trigger `/trustlens` directly in chat.

---

## Security & Privacy

- **Zero hardcoded secrets or private URLs**: All keys are read exclusively from environment variables; `.gitignore` blocks `.env`, `*.key`, and `*.pem`.
- **SSRF protection (`src/security.ts`)**: Optional `*_BASE_URL` overrides only permit public `https://` hosts—loopback, RFC1918 private IPv4, private/NAT64 IPv6, link-local metadata hosts, trailing-dot FQDNs, embedded credentials, and query/hash strings are blocked.
- **Secret redaction**: API keys and bearer tokens are scrubbed from all error messages before returning to the model or UI.
- **XSS-safe inline UI**: All DOM nodes in `ui/app.ts` are built with `document.createElement` and `textContent` (zero dynamic `innerHTML`) under strict `default-src 'none'` CSP.

---

## License

MIT License — see [LICENSE](./LICENSE).
