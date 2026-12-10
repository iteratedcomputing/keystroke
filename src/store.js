import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

export const DEFAULT_MODELS = [
  "anthropic/claude-opus-5.5",
  "openai/gpt-5.6-sol",
  "google/gemini-3.1-pro-preview",
];

export const DEFAULT_TASK_MODELS = {
  proofread: "anthropic/claude-haiku-5.5",
  digest: "anthropic/claude-haiku-5.5",
  seo: "anthropic/claude-haiku-5.5",
};

function taskModels(raw) {
  const result = { ...DEFAULT_TASK_MODELS };
  for (const task of Object.keys(DEFAULT_TASK_MODELS)) {
    const value = raw?.[task];
    if (typeof value === "string" && value.trim()) result[task] = value.trim();
  }
  return result;
}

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
    taskModels: taskModels(raw?.taskModels),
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

  async function config() {
    return normalizeConfig(await readJson(configFile, {}), defaultDraftsDir);
  }

  return {
    config,
    async updateConfig(patch) {
      const current = await config();
      const next = normalizeConfig(
        {
          ...current,
          ...patch,
          taskModels: { ...current.taskModels, ...patch.taskModels },
        },
        defaultDraftsDir,
      );
      await writeJson(configFile, next);
      return next;
    },
  };
}
