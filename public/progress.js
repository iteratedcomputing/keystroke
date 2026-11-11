export function duration(ms) {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, "0")}s`;
}

function count(text) {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

export function phase(message) {
  if (message.content) return "writing";
  if (message.thinking) return "thinking";
  return "waiting";
}

export function replyStatus(message, now = Date.now()) {
  const took = duration(now - (message.startedAt ?? now));
  const current = phase(message);
  if (current === "waiting") return `waiting for a reply · ${took}`;
  if (current === "thinking") {
    return `thinking · ${count(message.thinking).toLocaleString("en-US")} words · ${took}`;
  }
  return `writing · ${took}`;
}

export function replySummary(message) {
  const parts = [];
  if (message.tookMs) parts.push(duration(message.tookMs));
  if (message.thoughtMs) parts.push(`thought ${duration(message.thoughtMs)}`);
  const usage = message.usage;
  if (usage?.output) {
    parts.push(`${usage.output.toLocaleString("en-US")} tokens out`);
  }
  if (typeof usage?.cost === "number") parts.push(`$${usage.cost.toFixed(2)}`);
  return parts.join(" · ");
}
