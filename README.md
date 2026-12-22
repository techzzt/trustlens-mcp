# TrustLens MCP

**An open-source MCP server, inline MCP App UI, and `/trustlens` Agent Skill for calibrated trust in LLM responses.**

Audit whether an AI actually followed every condition in your prompt, spot sentences where independent model families disagree, and measure each condition's real causal impact via leave-one-out ablation — directly inside your existing chat workflow.

---

## Why TrustLens? (A Trustworthy AI Perspective)

Modern LLMs produce fluent, confident prose even when they silently drop instructions or guess on uncertain claims. TrustLens addresses four core Trustworthy AI gaps without forcing users into a separate dashboard:

1. **Instruction Faithfulness (Catching Silent Constraint Drops)**
   - Users often pack multiple constraints into a prompt (budget limits, length caps, required formats, prohibitions). Models frequently satisfy most of them while quietly ignoring one.
   - TrustLens extracts your prompt's conditions into a clean bullet list and flags missed or violated constraints (`[MISSED]`) immediately.

2. **Epistemic Uncertainty via Cross-Family Disagreement**
   - A single model's tone does not reflect its true uncertainty, and comparing two models from the same lab often shares the same training bias.
   - On demand, TrustLens queries **independent model families** (OpenAI, Anthropic, Google, Meta) in parallel and highlights only the specific sentences where models meaningfully disagree (`[DISPUTED]`), surfacing caveats and conflicting assumptions before you act on them.

3. **Measured Attribution Instead of Self-Report (Leave-One-Out Ablation)**
   - Asking an LLM *"which part of my prompt mattered?"* produces unfaithful self-explanations.
   - TrustLens supports leave-one-out condition ablation: removing each condition one by one and measuring how much (`%`) the response actually shifts. A near-0% shift is concrete evidence that the model ignored that constraint.

4. **Calibrated Attention (Zero Visual Noise)**
   - Highlighting every sentence causes alert fatigue. TrustLens leaves normal (satisfied and agreed) text completely uncolored and uses only **two subtle underline cues**:
     - **Dashed rose underline** → Missed prompt condition
     - **Amber underline** → Sentence disputed by other model families
     - **Hover linking** → Softly connects each condition bullet to its corresponding answer spans

---

## How It Works

TrustLens runs as a lightweight local **MCP (Model Context Protocol)** server paired with a portable `/trustlens` skill:

1. **Default Audit (`trustlens_audit`) — Local, Instant, 0 API Keys Required**
   - Trigger `/trustlens` on any prompt and response.
   - Extracts explicit prompt conditions as bullets, segments the response into sentences, evaluates each condition (`satisfied` vs. `missed`), and links conditions to response spans.
   - Renders an interactive 2-color underline UI inline on **MCP Apps**-capable hosts, or clean structured Markdown on CLI/text-only hosts.
2. **On-Demand Cross-Check (`trustlens_crosscheck`)**
   - Runs **only when you ask** (or click **Cross-check** in the inline UI) so everyday turns incur zero extra token cost.
   - Calls your chosen cross-family preset (`fast_free`, `balanced`, `deep_pro`, or `custom`) in parallel and attaches disagreement notes to disputed sentences.
3. **On-Demand Impact Test (`trustlens_ablation`)**
   - Removes each condition one by one (using a live LLM when an API key is configured, or deterministic local sensitivity estimation with no key) and reports each condition's `%` impact.

---

## Example Output

### Prompt
> *"Recommend a backend stack for a 2-person startup launching an MVP in 3 months. We need real-time chat and file uploads, want to stay under $40/mo, and include a free-tier comparison table."*

### 1. Condition Audit (`/trustlens`)

```markdown
### Your Conditions
- [PASS] 2-person startup · 3-month MVP timeline
- [PASS] Real-time chat and file uploads required
- [PASS] Keep monthly hosting under $40
- [MISSED] Include a free-tier comparison table — No table was included in the reply.
```

### 2. On-Demand Multi-Model Cross-Check (`balanced`)

```markdown
### Disputed Sentences
> "Pair Next.js on Vercel with Supabase to handle auth, Postgres, and real-time chat."  **[DISPUTED]**
- **GPT-4o mini (OpenAI)**: Preferred Firebase Firestore for real-time chat reconnection and offline sync.
- **Gemini 2.5 Flash (Google)**: Warned high-concurrency chat may outgrow Supabase Realtime limits.

> "This setup comfortably stays under $40/month for your first 1,000 active users."  **[DISPUTED]**
- **GPT-4o mini (OpenAI)**: Vercel Pro ($20) + Supabase Pro ($25) totals $45/mo, slightly exceeding $40.
```

### 3. On-Demand Condition Impact (`trustlens_ablation`)

| Condition | Impact (`%`) | Observed Effect When Removed |
| :--- | :---: | :--- |
| Real-time chat + file uploads | **85%** | Dropped Realtime and object storage recommendations |
| 2-person startup · 3-month MVP | **74%** | Shifted toward heavier Kubernetes / microservices |
| Monthly hosting under $40 | **62%** | Recommended managed AWS RDS Multi-AZ ($120+/mo) |
| Include a free-tier comparison table | **4%** | Output stayed 96% identical (confirms constraint was ignored) |

---

## Setup in Your Environment

### Step 1. Clone and Build

Requires **Node.js 18+**.

```bash
git clone https://github.com/techzzt/trustlens-mcp.git
cd trustlens-mcp
npm install
npm run build
npm test
```

Take note of the built server path:
- **macOS / Linux**: `/path/to/trustlens-mcp/dist/src/index.js`
- **Windows**: `C:/path/to/trustlens-mcp/dist/src/index.js`

---

### Step 2. Connect to Your AI Client

> **API Keys (Optional — BYOK):**
> - Leave `env` empty if you only want local condition auditing and local ablation (**free, 0 keys**).
> - Add **one `OPENROUTER_API_KEY`** (recommended — unlocks OpenAI, Anthropic, Google, and Meta models at once) or individual keys (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`) for live cross-checking and LLM ablation.

#### Option A: Claude Desktop
Open your Claude Desktop config file:
- **macOS**: `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows**: `%APPDATA%\Claude\claude_desktop_config.json`

Add `trustlens` under `mcpServers`, then restart Claude Desktop:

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

#### Option B: Claude Code
Register the MCP server from your terminal:

```bash
claude mcp add trustlens -- node /absolute/path/to/trustlens-mcp/dist/src/index.js
```

To also enable the `/trustlens` skill command, copy the skill folder into Claude's skills directory:

```bash
mkdir -p ~/.claude/skills/trustlens
cp skills/trustlens/SKILL.md ~/.claude/skills/trustlens/SKILL.md
```

#### Option C: Cursor / Antigravity / Codex
1. Add the same `mcpServers.trustlens` JSON block above to your client's MCP configuration (e.g., `.cursor/mcp.json` or Antigravity MCP settings).
2. Copy `skills/trustlens/SKILL.md` into your agent skills directory (`~/.agents/skills/trustlens/SKILL.md`) so `/trustlens` is available across conversations.

---

### Step 3. Use `/trustlens` in Chat

Once connected, use it directly in any conversation:

- **Audit the latest response**:
  ```text
  /trustlens
  ```
- **Audit with an explicit prompt**:
  ```text
  /trustlens Recommend a Postgres hosting plan under $20/mo with automated daily backups and zero cold starts.
  ```
- **Trigger on-demand follow-ups**:
  - *"Run cross-check with the balanced preset"* (or click **Cross-check** in the inline UI)
  - *"Run ablation to measure each condition's impact"* (or click **Impact test** in the inline UI)

---

## Model Presets

Available targets automatically adapt to whichever API key(s) you configure:

| Preset | Families / Tier | Best For |
| :--- | :--- | :--- |
| `fast_free` | Fast / Free-tier models (Gemini Flash, Llama, Claude Haiku) | Quick, low-cost checks |
| `balanced` | Mid-tier diverse trio (OpenAI + Anthropic + Google) | Everyday cross-checking |
| `deep_pro` | Frontier models (GPT-4o + Claude Sonnet + Gemini Pro) | High-stakes architecture & research |
| `custom` | Up to 6 user-specified model IDs | Custom comparisons |

---

## Security & Privacy

- **Zero hardcoded secrets or private endpoints**: All keys are read strictly from environment variables (`.gitignore` blocks `.env`, `*.key`, and `*.pem`).
- **SSRF protection (`src/security.ts`)**: Optional `*_BASE_URL` overrides only permit public `https://` hosts—loopback, RFC1918 private IPv4, private/NAT64 IPv6, link-local metadata endpoints, trailing-dot FQDNs, embedded credentials, and query/hash strings are blocked.
- **Secret redaction**: API keys and bearer tokens are scrubbed from all error messages before returning to the model or UI.
- **XSS-safe inline UI**: All DOM nodes in `ui/app.ts` are constructed via `document.createElement` and `textContent` (zero dynamic `innerHTML`) under strict `default-src 'none'` CSP.

---

## License

MIT License — see [LICENSE](./LICENSE).
