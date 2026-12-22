import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";
import type { AuditRecord, DisputedSegment, PresetId } from "../src/types.js";

// App state
let currentAudit: AuditRecord | null = null;
let activeDisputeId: string | null = null;
let selectedPreset: PresetId = "balanced";
let customModelsInput = "";
let isBusy = false;
let statusMessage = "";

// MCP Apps SDK instance
const app = new App({ name: "TrustLens", version: "0.1.0" }, {});

// Root mount node
const root = document.getElementById("app") as HTMLElement;

// Hover-linking element registries
const conditionNodes = new Map<string, HTMLLIElement>();
const segmentNodes = new Map<string, HTMLSpanElement>();
let disputeCardSlot: HTMLElement | null = null;

// Register lifecycle handlers before connect()
app.ontoolinput = () => {
  statusMessage = "Analyzing prompt conditions...";
  render();
};

app.ontoolresult = (result) => {
  const payload = result.structuredContent as AuditRecord | undefined;

  if (payload && typeof payload.auditId === "string") {
    currentAudit = payload;
    activeDisputeId = payload.disputes[0]?.id ?? null;

    if (payload.crossCheck?.preset) {
      selectedPreset = payload.crossCheck.preset;
    }

    statusMessage = "";
  }

  render();
};

app.onhostcontextchanged = (ctx) => {
  if (ctx.theme) {
    applyDocumentTheme(ctx.theme);
  }

  if (ctx.styles?.variables) {
    applyHostStyleVariables(ctx.styles.variables);
  }
};

// Highlight linked condition and response spans
function setHoverLink(conditionIds: string[], active: boolean): void {
  for (const condId of conditionIds) {
    const condEl = conditionNodes.get(condId);

    if (condEl) {
      condEl.classList.toggle("is-linked", active);
    }

    if (!currentAudit) {
      continue;
    }

    for (const seg of currentAudit.segments) {
      if (seg.missedConditionIds.includes(condId)) {
        const segEl = segmentNodes.get(seg.id);

        if (segEl) {
          segEl.classList.toggle("is-linked", active);
        }
      }
    }
  }
}

// Extract plain text error from MCP tool result
function extractToolErrorText(
  content: Array<{ type: string; text?: string }> | undefined,
  fallback: string,
): string {
  const text = content?.find((block) => block.type === "text" && typeof block.text === "string")?.text;
  return text?.trim() || fallback;
}

// Update active dispute card and span highlight in-place
function selectDisputeInPlace(disputeId: string | null): void {
  if (!currentAudit || activeDisputeId === disputeId) {
    return;
  }

  activeDisputeId = disputeId;

  for (const seg of currentAudit.segments) {
    const segEl = segmentNodes.get(seg.id);

    if (segEl) {
      segEl.classList.toggle("is-active-dispute", Boolean(seg.disputeId && seg.disputeId === activeDisputeId));
    }
  }

  if (disputeCardSlot) {
    const nextCard = renderDisputeCard(currentAudit);
    disputeCardSlot.replaceChildren();

    if (nextCard) {
      disputeCardSlot.appendChild(nextCard);
    }
  }
}

// Invoke on-demand cross-check tool
async function triggerCrossCheck(preset: PresetId, customRaw: string): Promise<void> {
  if (!currentAudit || isBusy) {
    return;
  }

  selectedPreset = preset;
  customModelsInput = customRaw;
  isBusy = true;
  statusMessage = `Running cross-check (${preset})...`;
  render();

  const customModels = customRaw
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

  try {
    const res = await app.callServerTool({
      name: "trustlens_crosscheck",
      arguments: {
        auditId: currentAudit.auditId,
        preset,
        ...(preset === "custom" ? { customModels } : {}),
      },
    });

    if (res.isError) {
      statusMessage = extractToolErrorText(
        res.content as Array<{ type: string; text?: string }> | undefined,
        "Cross-check failed.",
      );
      return;
    }

    const updated = res.structuredContent as AuditRecord | undefined;

    if (updated && typeof updated.auditId === "string") {
      currentAudit = updated;
      activeDisputeId = updated.disputes[0]?.id ?? null;
      statusMessage = updated.crossCheck?.note ?? "Cross-check complete.";
    } else {
      statusMessage = "Cross-check returned no audit payload.";
    }
  } catch (err) {
    statusMessage = err instanceof Error ? err.message : "Cross-check failed.";
  } finally {
    isBusy = false;
    render();
  }
}

// Invoke on-demand ablation tool
async function triggerAblation(): Promise<void> {
  if (!currentAudit || isBusy) {
    return;
  }

  isBusy = true;
  statusMessage = "Running leave-one-out ablation...";
  render();

  try {
    const res = await app.callServerTool({
      name: "trustlens_ablation",
      arguments: {
        auditId: currentAudit.auditId,
        mode: "auto",
      },
    });

    if (res.isError) {
      statusMessage = extractToolErrorText(
        res.content as Array<{ type: string; text?: string }> | undefined,
        "Ablation failed.",
      );
      return;
    }

    const updated = res.structuredContent as AuditRecord | undefined;

    if (updated && typeof updated.auditId === "string") {
      currentAudit = updated;
      statusMessage = updated.ablation?.note ?? "Ablation complete.";
    } else {
      statusMessage = "Ablation returned no audit payload.";
    }
  } catch (err) {
    statusMessage = err instanceof Error ? err.message : "Ablation failed.";
  } finally {
    isBusy = false;
    render();
  }
}

// Render full TrustLens inline view (DOM-safe, zero innerHTML)
function render(): void {
  root.replaceChildren();
  conditionNodes.clear();
  segmentNodes.clear();

  const shell = document.createElement("div");
  shell.className = "tl-shell";

  if (!currentAudit || (!currentAudit.prompt && !currentAudit.response)) {
    const empty = document.createElement("div");
    empty.className = "tl-empty";
    empty.textContent = statusMessage || "Run /trustlens or trustlens_audit to inspect an answer.";
    shell.appendChild(empty);
    root.appendChild(shell);
    return;
  }

  shell.appendChild(renderHeader(currentAudit));
  shell.appendChild(renderConditions(currentAudit));
  shell.appendChild(renderResponse(currentAudit));

  disputeCardSlot = document.createElement("div");
  const disputeCard = renderDisputeCard(currentAudit);

  if (disputeCard) {
    disputeCardSlot.appendChild(disputeCard);
  }

  shell.appendChild(disputeCardSlot);
  shell.appendChild(renderControls(currentAudit));

  if (statusMessage || currentAudit.crossCheck?.note || currentAudit.ablation?.note) {
    const status = document.createElement("div");
    status.className = "tl-status";
    status.textContent =
      statusMessage ||
      [currentAudit.crossCheck?.note, currentAudit.ablation?.note].filter(Boolean).join(" · ");
    shell.appendChild(status);
  }

  root.appendChild(shell);
}

// Header bar with summary badge and 2-color legend
function renderHeader(audit: AuditRecord): HTMLElement {
  const header = document.createElement("div");
  header.className = "tl-header";

  const titleGroup = document.createElement("div");
  titleGroup.className = "tl-title-group";

  const title = document.createElement("span");
  title.className = "tl-title";
  title.textContent = "TrustLens";

  const missedCount = audit.conditions.filter((c) => c.status === "missed").length;
  const badge = document.createElement("span");
  badge.className = "tl-badge";
  badge.textContent =
    `${audit.conditions.length - missedCount}/${audit.conditions.length} satisfied` +
    (missedCount > 0 ? ` · ${missedCount} missed` : "") +
    (audit.disputes.length > 0 ? ` · ${audit.disputes.length} disputed` : "");

  titleGroup.append(title, badge);

  const legend = document.createElement("div");
  legend.className = "tl-legend";

  const missedLegend = document.createElement("span");
  missedLegend.className = "tl-legend-missed";
  missedLegend.textContent = "Missed condition";

  const disputedLegend = document.createElement("span");
  disputedLegend.className = "tl-legend-disputed";
  disputedLegend.textContent = "Disputed sentence";

  legend.append(missedLegend, disputedLegend);
  header.append(titleGroup, legend);
  return header;
}

// Prompt condition bullet list
function renderConditions(audit: AuditRecord): HTMLElement {
  const wrap = document.createElement("div");

  const label = document.createElement("div");
  label.className = "tl-section-label";
  label.textContent = "Prompt Conditions";
  wrap.appendChild(label);

  const list = document.createElement("ul");
  list.className = "tl-conditions";

  for (const cond of audit.conditions) {
    const item = document.createElement("li");
    item.className = `tl-cond-item${cond.status === "missed" ? " is-missed" : ""}`;

    const dot = document.createElement("span");
    dot.className = "tl-cond-dot";

    const text = document.createElement("span");
    text.className = "tl-cond-text";
    text.textContent = cond.text;

    const meta = document.createElement("span");
    meta.className = "tl-cond-meta";

    if (typeof cond.impactPct === "number") {
      const pill = document.createElement("span");
      pill.className = "tl-impact-pill";
      pill.textContent = `${cond.impactPct}%`;
      pill.title = "Leave-one-out impact";
      meta.appendChild(pill);
    }

    const state = document.createElement("span");
    state.textContent = cond.status === "missed" ? "missed" : "pass";
    meta.appendChild(state);

    item.append(dot, text, meta);

    if (cond.status === "missed") {
      item.addEventListener("mouseenter", () => setHoverLink([cond.id], true));
      item.addEventListener("mouseleave", () => setHoverLink([cond.id], false));
    }

    conditionNodes.set(cond.id, item);
    list.appendChild(item);
  }

  wrap.appendChild(list);
  return wrap;
}

// Response body with 2-color underlines
function renderResponse(audit: AuditRecord): HTMLElement {
  const wrap = document.createElement("div");

  const label = document.createElement("div");
  label.className = "tl-section-label";
  label.textContent = "Response";
  wrap.appendChild(label);

  const box = document.createElement("div");
  box.className = "tl-response-box";

  audit.segments.forEach((seg, index) => {
    const span = document.createElement("span");
    span.className = "tl-seg";
    span.textContent = seg.text;

    if (seg.missedConditionIds.length > 0) {
      span.classList.add("is-missed");
      span.addEventListener("mouseenter", () => setHoverLink(seg.missedConditionIds, true));
      span.addEventListener("mouseleave", () => setHoverLink(seg.missedConditionIds, false));
    }

    if (seg.disputeId) {
      span.classList.add("is-disputed");

      if (seg.disputeId === activeDisputeId) {
        span.classList.add("is-active-dispute");
      }

      const selectDispute = () => {
        selectDisputeInPlace(seg.disputeId);
      };

      span.addEventListener("mouseenter", selectDispute);
      span.addEventListener("click", selectDispute);
    }

    segmentNodes.set(seg.id, span);
    box.appendChild(span);

    if (index < audit.segments.length - 1) {
      box.appendChild(document.createTextNode(" "));
    }
  });

  wrap.appendChild(box);
  return wrap;
}

// Disputed sentence detail card
function renderDisputeCard(audit: AuditRecord): HTMLElement | null {
  if (audit.disputes.length === 0) {
    return null;
  }

  const dispute: DisputedSegment | undefined =
    audit.disputes.find((d) => d.id === activeDisputeId) ?? audit.disputes[0];

  if (!dispute) {
    return null;
  }

  const card = document.createElement("div");
  card.className = "tl-dispute-card is-open";

  const title = document.createElement("div");
  title.className = "tl-dispute-title";
  title.textContent = `Disputed (${Math.round(dispute.disagreementRatio * 100)}% disagreement): ${dispute.segmentId}`;

  const list = document.createElement("ul");
  list.className = "tl-verdict-list";

  for (const verdict of dispute.verdicts) {
    const li = document.createElement("li");
    li.textContent = `${verdict.model} [${verdict.verdict}]: ${verdict.note}`;
    list.appendChild(li);
  }

  card.append(title, list);
  return card;
}

// On-demand Cross-Check & Ablation controls
function renderControls(audit: AuditRecord): HTMLElement {
  const bar = document.createElement("div");
  bar.className = "tl-controls";

  const canCallTools = Boolean(app.getHostCapabilities()?.serverTools);

  const select = document.createElement("select");
  select.className = "tl-select";
  select.disabled = isBusy || !canCallTools;

  for (const preset of audit.presets) {
    const opt = document.createElement("option");
    opt.value = preset.id;
    opt.textContent = preset.label;
    opt.selected = preset.id === selectedPreset;
    select.appendChild(opt);
  }

  const customInput = document.createElement("input");
  customInput.type = "text";
  customInput.className = "tl-input";
  customInput.placeholder = "openai/gpt-4o-mini, claude-3-5-haiku-latest";
  customInput.value = customModelsInput;
  customInput.style.display = select.value === "custom" ? "inline-block" : "none";
  customInput.disabled = isBusy || !canCallTools;

  customInput.addEventListener("input", () => {
    customModelsInput = customInput.value;
  });

  select.addEventListener("change", () => {
    selectedPreset = select.value as PresetId;
    customInput.style.display = select.value === "custom" ? "inline-block" : "none";
  });

  const crossBtn = document.createElement("button");
  crossBtn.type = "button";
  crossBtn.className = "tl-btn";
  crossBtn.textContent = "Cross-Check";
  crossBtn.disabled = isBusy || !canCallTools;
  crossBtn.addEventListener("click", () => {
    void triggerCrossCheck(select.value as PresetId, customInput.value);
  });

  const ablationBtn = document.createElement("button");
  ablationBtn.type = "button";
  ablationBtn.className = "tl-btn";
  ablationBtn.textContent = "Ablation %";
  ablationBtn.disabled = isBusy || !canCallTools;
  ablationBtn.addEventListener("click", () => {
    void triggerAblation();
  });

  bar.append(select, customInput, crossBtn, ablationBtn);
  return bar;
}

// Boot MCP App connection
async function init(): Promise<void> {
  render();

  try {
    await app.connect();
  } catch {
    statusMessage = "Unable to connect to MCP Apps host.";
    render();
    return;
  }

  const ctx = app.getHostContext();

  if (ctx?.theme) {
    applyDocumentTheme(ctx.theme);
  }

  if (ctx?.styles?.variables) {
    applyHostStyleVariables(ctx.styles.variables);
  }

  render();
}

void init();
