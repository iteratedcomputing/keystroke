import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

export const DEFAULT_MODELS = [
  "anthropic/claude-opus-5.5",
  "openai/gpt-5.6-sol",
  "google/gemini-3.1-pro-preview",
];

export function resolveStateDir(
  env = process.env,
  platform = process.platform,
) {
  if (env.KEYSTROKE_STATE_DIR) return path.resolve(env.KEYSTROKE_STATE_DIR);
  if (platform === "darwin") {
    return path.join(homedir(), "Library", "Application Support", "keystroke");
  }
  return path.join(
    env.XDG_CONFIG_HOME || path.join(homedir(), ".config"),
    "keystroke",
  );
}

export function expandHome(value) {
  if (value === "~") return homedir();
  if (value.startsWith("~/")) return path.join(homedir(), value.slice(2));
  return value;
}

function unique(values) {
  return [...new Set(values)];
}

export function normalizeConfig(raw, defaultDraftsDir) {
  const seen = new Set();
  const destinations = [];
  for (const entry of Array.isArray(raw?.destinations)
    ? raw.destinations
    : []) {
    if (typeof entry?.path !== "string") continue;
    const expanded = expandHome(entry.path.trim());
    if (!path.isAbsolute(expanded)) continue;
    const resolved = path.resolve(expanded);
    if (seen.has(resolved)) continue;
    seen.add(resolved);
    destinations.push({ path: resolved, enabled: entry.enabled !== false });
  }
  if (destinations.length === 0) {
    destinations.push({ path: defaultDraftsDir, enabled: true });
  }
  if (!destinations.some((d) => d.enabled)) destinations[0].enabled = true;

  const models = unique(
    (Array.isArray(raw?.models) ? raw.models : [])
      .filter((m) => typeof m === "string")
      .map((m) => m.trim())
      .filter(Boolean),
  );
  return {
    destinations,
    models: models.length ? models : [...DEFAULT_MODELS],
  };
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return fallback;
  }
}

async function writeJson(file, value) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, `${JSON.stringify(value, null, 2)}\n`);
  await rename(tmp, file);
}

export function createStore({ dir, defaultDraftsDir }) {
  const configFile = path.join(dir, "config.json");
  const ideasFile = path.join(dir, "ideas.json");

  async function config() {
    return normalizeConfig(await readJson(configFile, {}), defaultDraftsDir);
  }

  async function ideas() {
    const list = await readJson(ideasFile, []);
    return Array.isArray(list) ? list : [];
  }

  return {
    config,
    async updateConfig(patch) {
      const next = normalizeConfig(
        { ...(await config()), ...patch },
        defaultDraftsDir,
      );
      await writeJson(configFile, next);
      return next;
    },
    ideas,
    async addIdea(text) {
      const idea = {
        id: randomUUID(),
        text,
        createdAt: new Date().toISOString(),
      };
      await writeJson(ideasFile, [idea, ...(await ideas())]);
      return idea;
    },
    async removeIdea(id) {
      const list = await ideas();
      const next = list.filter((idea) => idea.id !== id);
      await writeJson(ideasFile, next);
      return next.length !== list.length;
    },
  };
}
