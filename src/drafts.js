import { existsSync } from "node:fs";
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  rename,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { slugify, today } from "./hook.js";

export function resolveDraftsDir(env = process.env) {
  return path.resolve(
    env.KEYSTROKE_DRAFTS_DIR || path.join(homedir(), "Documents", "keystroke"),
  );
}

function freshPath(dir, title) {
  const base = `${today()}-${slugify(title)}`;
  let candidate = path.join(dir, `${base}.md`);
  for (let n = 2; existsSync(candidate); n++) {
    candidate = path.join(dir, `${base}-${n}.md`);
  }
  return candidate;
}

export function insideDir(file, dir) {
  return path.resolve(file).startsWith(`${path.resolve(dir)}${path.sep}`);
}

export async function saveDraft({ dir, title, content, file }) {
  await mkdir(dir, { recursive: true });
  const reuse =
    typeof file === "string" && file.endsWith(".md") && insideDir(file, dir);
  const target = reuse ? path.resolve(file) : freshPath(dir, title);
  await writeFile(target, content);
  return target;
}

export async function createDraft({ dirs, title }) {
  const name = typeof title === "string" ? title.trim() : "";
  if (!name) return { status: 400, error: "give the new post a title" };
  if (!dirs.length) {
    return { status: 400, error: "tick a folder to save posts into" };
  }
  const files = {};
  for (const dir of dirs) {
    await mkdir(dir, { recursive: true });
    files[dir] = freshPath(dir, name);
    await writeFile(files[dir], "", { flag: "wx" });
  }
  return { title: name, files };
}

const MAX_DEPTH = 3;
const MAX_FILES = 500;

export function draftTitle(name, content) {
  const heading = content
    .replace(/^---\n[\s\S]*?\n---\n?/, "")
    .trimStart()
    .match(/^#\s+(.+)/);
  if (heading) return heading[1].trim();
  return name
    .replace(/\.md$/, "")
    .replace(/^\d{4}-\d{2}-\d{2}-/, "")
    .replace(/-\d+$/, "")
    .replace(/-/g, " ");
}

function words(content) {
  return content.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

async function walk(dir, depth, budget) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const nodes = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".") || budget.left <= 0) continue;
    if (entry.isDirectory() && entry.name === "archive") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory() && depth < MAX_DEPTH) {
      const children = await walk(full, depth + 1, budget);
      if (children.length) {
        nodes.push({ type: "dir", name: entry.name, path: full, children });
      }
    } else if (entry.isFile() && entry.name.endsWith(".md")) {
      budget.left--;
      const [content, info] = await Promise.all([
        readFile(full, "utf8"),
        stat(full),
      ]);
      nodes.push({
        type: "file",
        name: entry.name,
        path: full,
        title: draftTitle(entry.name, content),
        words: words(content),
        modified: info.mtime.toISOString(),
      });
    }
  }
  return nodes.sort((a, b) =>
    a.type === b.type
      ? a.type === "file"
        ? b.modified.localeCompare(a.modified)
        : a.name.localeCompare(b.name)
      : a.type === "dir"
        ? -1
        : 1,
  );
}

export async function listDrafts(destinations) {
  const budget = { left: MAX_FILES };
  return Promise.all(
    destinations.map(async (d) => ({
      type: "dir",
      name: path.basename(d.path) || d.path,
      path: d.path,
      enabled: d.enabled,
      exists: existsSync(d.path),
      children: await walk(d.path, 1, budget),
    })),
  );
}

export async function readDraftFile(file, destinations) {
  const resolved = path.resolve(file);
  const inside = destinations.some((d) => insideDir(resolved, d.path));
  if (!inside || !resolved.endsWith(".md")) return null;
  try {
    return await readFile(resolved, "utf8");
  } catch {
    return null;
  }
}

export function resolveTrashDir(env = process.env) {
  return path.resolve(
    env.KEYSTROKE_TRASH_DIR || path.join(homedir(), ".Trash"),
  );
}

function draftIn(file, dirs) {
  if (typeof file !== "string" || !file.endsWith(".md")) return null;
  const resolved = path.resolve(file);
  if (!dirs.some((dir) => insideDir(resolved, dir))) return null;
  return existsSync(resolved) ? resolved : null;
}

export async function renameDraft({ file, name, dirs }) {
  const source = draftIn(file, dirs);
  if (!source) return { status: 404, error: "not a draft in your folders" };
  let next = typeof name === "string" ? name.trim() : "";
  if (!next || next.includes("/") || next.startsWith(".")) {
    return {
      status: 400,
      error: "pick a name without slashes or a leading dot",
    };
  }
  if (!next.endsWith(".md")) next += ".md";
  const target = path.join(path.dirname(source), next);
  if (target === source) return { path: source };
  if (existsSync(target)) {
    return { status: 409, error: `${next} already exists in that folder` };
  }
  await rename(source, target);
  return { path: target };
}

export async function trashDraft({ file, dirs, trashDir }) {
  const source = draftIn(file, dirs);
  if (!source) return { status: 404, error: "not a draft in your folders" };
  await mkdir(trashDir, { recursive: true });
  const base = path.basename(source, ".md");
  let target = path.join(trashDir, `${base}.md`);
  for (let n = 2; existsSync(target); n++) {
    target = path.join(trashDir, `${base} ${n}.md`);
  }
  try {
    await rename(source, target);
  } catch (error) {
    if (error.code !== "EXDEV") throw error;
    await copyFile(source, target);
    await unlink(source);
  }
  return { trashed: target };
}

export function existingDraft(file, dirs) {
  return draftIn(file, dirs);
}
