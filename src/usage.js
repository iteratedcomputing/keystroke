import { appendFile, mkdir, readFile } from "node:fs/promises";
import path from "node:path";

const RECENT = 8;

export function usageFromSse(text) {
  let found = null;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line.startsWith("data:") || !line.includes('"usage"')) continue;
    try {
      const usage = JSON.parse(line.slice(5).trim()).usage;
      if (usage) found = usage;
    } catch {}
  }
  return found;
}

function entry({ task, model, usage }, at) {
  return {
    at: at.toISOString(),
    task: task || "chat",
    model,
    input: usage?.prompt_tokens ?? 0,
    output: usage?.completion_tokens ?? 0,
    cost: usage?.cost ?? null,
  };
}

function bucket() {
  return { calls: 0, input: 0, output: 0, cost: 0 };
}

function add(total, row) {
  total.calls += 1;
  total.input += row.input;
  total.output += row.output;
  total.cost += row.cost ?? 0;
}

function localDay(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export function summarize(rows, now = new Date()) {
  const today = bucket();
  const month = bucket();
  const all = bucket();
  const tasks = new Map();
  for (const row of rows) {
    const at = new Date(row.at);
    add(all, row);
    if (
      at.getFullYear() === now.getFullYear() &&
      at.getMonth() === now.getMonth()
    ) {
      add(month, row);
      if (localDay(at) === localDay(now)) add(today, row);
    }
    const key = `${row.task}\u0000${row.model}`;
    if (!tasks.has(key)) {
      tasks.set(key, { task: row.task, model: row.model, ...bucket() });
    }
    add(tasks.get(key), row);
  }
  return {
    today,
    month,
    all,
    tasks: [...tasks.values()].sort((a, b) => b.cost - a.cost),
    recent: rows.slice(-RECENT).reverse(),
  };
}

export function createUsage({ file, now = () => new Date() }) {
  async function rows() {
    let text;
    try {
      text = await readFile(file, "utf8");
    } catch {
      return [];
    }
    return text
      .split("\n")
      .filter(Boolean)
      .flatMap((line) => {
        try {
          return [JSON.parse(line)];
        } catch {
          return [];
        }
      });
  }

  return {
    file,
    async record(call) {
      await mkdir(path.dirname(file), { recursive: true });
      await appendFile(file, `${JSON.stringify(entry(call, now()))}\n`);
    },
    rows,
    async summary() {
      return summarize(await rows(), now());
    },
  };
}
