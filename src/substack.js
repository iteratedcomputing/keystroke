import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { slugify } from "./hook.js";

const REPO_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export function resolvePublishedDir(env = process.env) {
  return path.resolve(
    env.KEYSTROKE_PUBLISHED_DIR || path.join(REPO_DIR, "published"),
  );
}

export function feedUrl(publication) {
  const value = (publication || "").trim();
  if (!value) return null;
  const host = value.includes("://")
    ? new URL(value).host
    : value.split("/")[0];
  return `https://${host}/feed`;
}

function decode(text) {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (match, name) => ENTITIES[name] ?? match);
}

function field(item, tag) {
  const match = item.match(
    new RegExp(
      `<${tag}[^>]*>(?:<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>|([\\s\\S]*?))</${tag}>`,
    ),
  );
  return match ? (match[1] ?? decode(match[2] ?? "")).trim() : "";
}

export function htmlToMarkdown(html) {
  let text = html
    .replace(/<form[\s\S]*?<\/form>/gi, "")
    .replace(/<p class="cta-caption">[\s\S]*?<\/p>/gi, "")
    .replace(/<(button|script|style|figcaption)[\s\S]*?<\/\1>/gi, "")
    .replace(/<img[^>]*>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<hr[^>]*>/gi, "\n\n---\n\n")
    .replace(
      /<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi,
      (_, level, inner) =>
        `\n\n${"#".repeat(Number(level))} ${inner.trim()}\n\n`,
    )
    .replace(/<(strong|b)>([\s\S]*?)<\/\1>/gi, "**$2**")
    .replace(/<(em|i)>([\s\S]*?)<\/\1>/gi, "*$2*")
    .replace(/<a [^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, "[$2]($1)")
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, "\n- $1")
    .replace(/<\/(ul|ol)>/gi, "\n\n")
    .replace(/<p[^>]*>([\s\S]*?)<\/p>/gi, "\n\n$1\n\n");
  let previous;
  do {
    previous = text;
    text = text.replace(
      /<blockquote[^>]*>((?:(?!<blockquote)[\s\S])*?)<\/blockquote>/i,
      (_, inner) =>
        `\n\n${inner
          .trim()
          .replace(/\n{3,}/g, "\n\n")
          .split("\n")
          .map((line) => `> ${line}`.trimEnd())
          .join("\n")}\n\n`,
    );
  } while (text !== previous);
  return decode(text.replace(/<[^>]+>/g, ""))
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function parseFeed(xml) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].map(([, item]) => {
    const date = new Date(field(item, "pubDate"));
    return {
      title: field(item, "title"),
      subtitle: field(item, "description"),
      url: field(item, "link"),
      date: Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10),
      content: htmlToMarkdown(field(item, "content:encoded")),
    };
  });
}

function frontMatter(post) {
  const lines = ["title", "subtitle", "url", "date"].map(
    (key) => `${key}: ${String(post[key]).replace(/\n/g, " ")}`,
  );
  return `---\n${lines.join("\n")}\n---\n\n${post.content}\n`;
}

function parseFile(source) {
  const match = source.match(/^---\n([\s\S]*?)\n---\n\n?([\s\S]*)$/);
  if (!match) return null;
  const post = { content: match[2].trim() };
  for (const line of match[1].split("\n")) {
    const pair = line.match(/^(\w+):\s?(.*)$/);
    if (pair) post[pair[1]] = pair[2];
  }
  return post;
}

export function createSubstack({ dir, publication, fetchImpl = fetch }) {
  const url = feedUrl(publication);

  async function list() {
    let names;
    try {
      names = await readdir(dir);
    } catch {
      return [];
    }
    const posts = await Promise.all(
      names
        .filter((name) => name.endsWith(".md"))
        .map(async (name) => {
          const post = parseFile(await readFile(path.join(dir, name), "utf8"));
          return post && { id: name.slice(0, -3), ...post };
        }),
    );
    return posts.filter(Boolean).sort((a, b) => b.date.localeCompare(a.date));
  }

  return {
    configured: Boolean(url),
    publication: url ? new URL(url).host : "",
    list,
    async sync() {
      if (!url) throw new Error("set KEYSTROKE_SUBSTACK in .env");
      const response = await fetchImpl(url, {
        signal: AbortSignal.timeout(15000),
        headers: { "user-agent": "keystroke" },
      });
      if (!response.ok)
        throw new Error(`substack feed returned ${response.status}`);
      const posts = parseFeed(await response.text()).filter((p) => p.title);
      await mkdir(dir, { recursive: true });
      await Promise.all(
        posts.map((post) =>
          writeFile(
            path.join(dir, `${post.date}-${slugify(post.title)}.md`),
            frontMatter(post),
          ),
        ),
      );
      return list();
    },
  };
}
