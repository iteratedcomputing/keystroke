import { api } from "./api.js";
import { parsePunchList } from "./edits.js";
import { PROOF_SYSTEM, proofMessage } from "./prompts.js";
import {
  acceptEdit,
  editStatus,
  rejectEdit,
  revealEdit,
} from "./suggestions.js";
import {
  isRunning,
  newId,
  recoverThread,
  runThread,
  shortModel,
  stopThread,
} from "./threads.js";

const $ = (id) => document.getElementById(id);
const LABELS = { accepted: "fixed", rejected: "skipped", missing: "changed" };

let ctx = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function model() {
  return ctx.config().taskModels?.proofread || ctx.config().models[0];
}

function proof() {
  return ctx.session().proof ?? null;
}

function reply() {
  const thread = proof();
  if (!thread) return null;
  return thread.messages.findLast((m) => m.role === "assistant") ?? null;
}

function items() {
  const seen = new Set();
  return parsePunchList(reply()?.content).filter((item) => {
    const key = `${item.before}\u0000${item.after}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function words(text) {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function run() {
  const current = proof();
  if (current && isRunning(current.id)) {
    stopThread(current.id);
    return;
  }
  const draft = ctx.draft();
  if (!draft.content.trim()) return;
  const thread = { id: newId(), model: model(), messages: [] };
  ctx.session().proof = thread;
  runThread(
    thread,
    {
      content: "proofread",
      sent: proofMessage(draft),
      attached: `draft attached · ${words(draft.content)} words`,
    },
    {
      persist: ctx.persist,
      onUpdate: render,
      task: "proofread",
      system: PROOF_SYSTEM,
    },
  );
}

function acceptAll() {
  for (const item of items()) {
    if (editStatus(item) === "open") acceptEdit(item);
  }
  render();
}

function row(item) {
  const status = editStatus(item);
  const node = el("li", `punch ${status}`);
  const kind = item.kind.replace(/\s+/g, "-");
  node.append(el("span", `kind kind-${kind}`, item.kind));
  const change = el("button", "change");
  change.title = "show in the draft";
  change.append(el("span", "del", item.before));
  if (item.after) {
    change.append(el("span", "arrow", "→"), el("span", "add", item.after));
  }
  change.addEventListener("click", () => revealEdit(item));
  node.append(change);
  if (status === "open") {
    const actions = el("span", "actions");
    const yes = el("button", "suggest-button", "✓");
    yes.title = "accept";
    yes.addEventListener("click", () => {
      acceptEdit(item);
      render();
    });
    const no = el("button", "suggest-button", "✕");
    no.title = "skip";
    no.addEventListener("click", () => {
      rejectEdit(item);
      render();
    });
    actions.append(yes, no);
    node.append(actions);
  } else {
    node.append(el("span", "outcome", LABELS[status]));
  }
  return node;
}

export function openCount() {
  if (!ctx) return 0;
  return items().filter((item) => editStatus(item) === "open").length;
}

export function render() {
  if (!ctx) return;
  const count = openCount();
  $("proof-count").textContent = count ? String(count) : "";
  if ($("mode-proof").hidden || $("sidebar-right").hidden) return;
  const thread = proof();
  const running = Boolean(thread && isRunning(thread.id));
  const latest = reply();
  const list = items();
  if (document.activeElement !== $("proof-model")) {
    $("proof-model").value = model();
  }
  $("proof-run").textContent = running
    ? "stop"
    : thread
      ? "proofread again"
      : "proofread";
  $("punch-list").replaceChildren(...list.map(row));
  const done = list.length - count;
  $("proof-tally").textContent = running
    ? `proofreading with ${shortModel(thread.model)}…${list.length ? ` ${list.length} so far` : ""}`
    : list.length
      ? `${list.length} fix${list.length === 1 ? "" : "es"} from ${shortModel(latest.model)} · ${count ? `${count} left` : "all done"}${done ? ` · ${done} handled` : ""}`
      : "";
  $("proof-accept-all").hidden = running || count < 2;
  $("proof-summary").hidden = !$("proof-tally").textContent;
  const empty = !thread
    ? "a fast, cheap model reads the draft for typos, grammar, doubled words, and word choice. each fix lands here and inline in the draft; take it or leave it."
    : !running && latest?.content && !list.length && !latest.error
      ? "nothing to fix."
      : "";
  $("proof-empty").textContent = empty;
  $("proof-empty").hidden = !empty;
  $("proof-error").textContent = latest?.error || "";
  $("proof-error").hidden = !latest?.error;
}

export function sessionChanged() {
  if (!ctx) return;
  const thread = proof();
  if (thread) recoverThread(thread);
  render();
}

export function initPunchList(options) {
  ctx = options;
  $("proof-run").addEventListener("click", run);
  $("proof-accept-all").addEventListener("click", acceptAll);
  $("proof-model").addEventListener("change", async () => {
    const value = $("proof-model").value.trim();
    if (!value) return;
    try {
      ctx.setConfig(
        await api.put("/api/config", { taskModels: { proofread: value } }),
      );
    } catch {}
    render();
  });
  sessionChanged();
}
