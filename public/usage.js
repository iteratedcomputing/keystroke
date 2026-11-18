import { api } from "./api.js";
import { displayPath } from "./sidebar-left.js";
import { shortModel } from "./threads.js";

const $ = (id) => document.getElementById(id);
const TASKS = {
  draft: "whole draft",
  passage: "passages",
  proofread: "proofread",
  digest: "post digests",
  voice: "voice profile",
  seo: "seo description",
  chat: "chat",
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function money(cost) {
  if (!cost) return "$0";
  if (cost < 0.01) return "<$0.01";
  return `$${cost.toFixed(2)}`;
}

export function tokens(count) {
  if (count >= 1e6) return `${(count / 1e6).toFixed(1)}m`;
  if (count >= 1e3) return `${Math.round(count / 1e3)}k`;
  return String(count);
}

function render(summary) {
  $("usage-today").textContent = summary.today.calls
    ? `${money(summary.today.cost)} today`
    : "";
  const { month } = summary;
  $("usage-month").textContent = month.calls
    ? `this month ${money(month.cost)} · ${month.calls} call${month.calls === 1 ? "" : "s"} · ${tokens(month.input + month.output)} tokens`
    : "no model calls yet this month.";
  const list = $("usage-tasks");
  list.replaceChildren(
    ...summary.tasks.map((row) => {
      const item = el("li");
      item.title = `${row.model}\n${tokens(row.input)} in · ${tokens(row.output)} out`;
      item.append(
        el("span", "task", TASKS[row.task] ?? row.task),
        el(
          "span",
          "detail",
          `${shortModel(row.model)} · ${row.calls} call${row.calls === 1 ? "" : "s"}`,
        ),
        el("span", "cost", money(row.cost)),
      );
      return item;
    }),
  );
  $("usage-file").textContent =
    `every call logged to ${displayPath(summary.file)}`;
}

export async function refreshUsage() {
  try {
    render(await api.get("/api/usage"));
  } catch {}
}

export function initUsage({ aiConfigured }) {
  if (!aiConfigured) return;
  $("usage-panel").hidden = false;
  refreshUsage();
}
