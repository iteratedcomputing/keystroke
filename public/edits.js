const EDIT_BLOCK =
  /<edit>\s*<old>([\s\S]*?)<\/old>\s*<new>([\s\S]*?)<\/new>\s*<\/edit>/g;

function trimNewlines(text) {
  return text.replace(/^\n+|\n+$/g, "");
}

export function parseEdits(text) {
  const edits = [];
  for (const match of (text || "").matchAll(EDIT_BLOCK)) {
    const before = trimNewlines(match[1]);
    const after = trimNewlines(match[2]);
    if (before && before !== after) edits.push({ before, after });
  }
  return edits;
}

function diffBlock(before, after) {
  const lines = [
    ...before.split("\n").map((line) => `- ${line}`),
    ...(after ? after.split("\n").map((line) => `+ ${line}`) : []),
  ];
  return `\n\`\`\`diff\n${lines.join("\n")}\n\`\`\`\n`;
}

const PUNCH_ITEM =
  /(?:\*\*([^*\n]+?)\*\*\s*:?\s*)?<edit>\s*<old>([\s\S]*?)<\/old>\s*<new>([\s\S]*?)<\/new>\s*<\/edit>/g;

export function parsePunchList(text) {
  const items = [];
  for (const match of (text || "").matchAll(PUNCH_ITEM)) {
    const before = trimNewlines(match[2]);
    const after = trimNewlines(match[3]);
    if (!before || before === after) continue;
    const kind = (match[1] || "fix").trim().toLowerCase().replace(/:$/, "");
    items.push({ kind, before, after });
  }
  return items;
}

export function editsAsDiff(text) {
  const replaced = (text || "").replace(EDIT_BLOCK, (_, before, after) =>
    diffBlock(trimNewlines(before), trimNewlines(after)),
  );
  const open = replaced.lastIndexOf("<edit>");
  return open !== -1 && !replaced.includes("</edit>", open)
    ? replaced.slice(0, open)
    : replaced;
}

export function editKey({ before, after }) {
  let hash = 5381;
  for (const char of `${before}\u0000${after}`) {
    hash = ((hash << 5) + hash + char.codePointAt(0)) >>> 0;
  }
  return hash.toString(36);
}

export function locateEdits(doc, edits, resolved = {}) {
  const placed = [];
  const seen = new Set();
  for (const edit of edits) {
    const key = editKey(edit);
    if (seen.has(key) || resolved[key]) continue;
    seen.add(key);
    const from = doc.indexOf(edit.before);
    if (from === -1) continue;
    const to = from + edit.before.length;
    if (placed.some((p) => from < p.to && to > p.from)) continue;
    placed.push({ ...edit, key, from, to });
  }
  return placed.sort((a, b) => a.from - b.from);
}
