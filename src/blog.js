import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { expandHome } from "./store.js";

const FILE = /^(\d{4})-(\d{2})-(\d{2})-(.+)\.(md|markdown)$/;

export function resolveBlogDirs(env = process.env) {
  return (env.KEYSTROKE_BLOG_DIRS || "")
    .split(":")
    .map((dir) => dir.trim())
    .filter(Boolean)
    .map((dir) => path.resolve(expandHome(dir)));
}

function unquote(value) {
  const trimmed = value.trim();
  const quoted = trimmed.match(/^(["'])([\s\S]*)\1$/);
  return quoted ? quoted[2] : trimmed;
}

function postUrl(baseUrl, meta, [, year, month, day, slug]) {
  if (!baseUrl) return "";
  const base = baseUrl.replace(/\/+$/, "");
  if (meta.permalink) return `${base}/${meta.permalink.replace(/^\/+/, "")}`;
  return `${base}/${year}/${month}/${day}/${slug}/`;
}

export function parseBlogPost(name, source, baseUrl = "") {
  const file = name.match(FILE);
  if (!file) return null;
  const front = source.match(/^---\n([\s\S]*?)\n---\n?/);
  const meta = {};
  for (const line of front ? front[1].split("\n") : []) {
    const pair = line.match(/^(\w+):\s*(.*)$/);
    if (pair) meta[pair[1]] = unquote(pair[2]);
  }
  if (meta.published === "false") return null;
  const content = source
    .slice(front ? front[0].length : 0)
    .replace(/<!--\s*more\s*-->/g, "")
    .replace(/\{%[\s\S]*?%\}/g, "")
    .trim();
  const [, year, month, day, slug] = file;
  return {
    id: `blog-${name.replace(/\.(md|markdown)$/, "")}`,
    source: "blog",
    title: meta.title || slug.replace(/-/g, " "),
    subtitle: meta.description || meta.subtitle || "",
    date: (meta.date || `${year}-${month}-${day}`).slice(0, 10),
    url: postUrl(baseUrl, meta, file),
    content,
  };
}

export function createBlog({ dirs = [], baseUrl = "" }) {
  return {
    configured: dirs.length > 0,
    async list() {
      const posts = await Promise.all(
        dirs.map(async (dir) => {
          let names;
          try {
            names = await readdir(dir);
          } catch {
            return [];
          }
          return Promise.all(
            names
              .filter((name) => FILE.test(name))
              .map(async (name) =>
                parseBlogPost(
                  name,
                  await readFile(path.join(dir, name), "utf8"),
                  baseUrl,
                ),
              ),
          );
        }),
      );
      return posts.flat().filter(Boolean);
    },
  };
}

function key(title) {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export function mergeCorpus(substack, blog) {
  const seen = new Set(substack.map((post) => key(post.title)));
  return [
    ...substack.map((post) => ({ ...post, source: "substack" })),
    ...blog.filter((post) => !seen.has(key(post.title))),
  ].sort((a, b) => b.date.localeCompare(a.date));
}
