const MAX_BYTES = 512 * 1024;
const TIMEOUT_MS = 6000;
const ENTITIES = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

function decode(text) {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) =>
      String.fromCodePoint(parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z]+);/gi, (match, name) => ENTITIES[name] ?? match)
    .replace(/\s+/g, " ")
    .trim();
}

function attributes(tag) {
  const attrs = {};
  for (const match of tag.matchAll(
    /([a-z:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi,
  )) {
    attrs[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4];
  }
  return attrs;
}

export function parsePreview(html, url) {
  const meta = {};
  for (const [tag] of html.matchAll(/<meta\b[^>]*>/gi)) {
    const attrs = attributes(tag);
    const key = (attrs.property || attrs.name || "").toLowerCase();
    if (key && attrs.content && !(key in meta))
      meta[key] = decode(attrs.content);
  }
  const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const image = meta["og:image"] || meta["twitter:image"];
  let resolvedImage = "";
  try {
    resolvedImage = image ? new URL(image, url).href : "";
  } catch {}
  return {
    url,
    site: meta["og:site_name"] || new URL(url).hostname.replace(/^www\./, ""),
    title:
      meta["og:title"] ||
      meta["twitter:title"] ||
      (titleTag ? decode(titleTag[1]) : ""),
    description:
      meta["og:description"] ||
      meta["twitter:description"] ||
      meta.description ||
      "",
    image: /^https?:/.test(resolvedImage) ? resolvedImage : "",
  };
}

async function readCapped(response) {
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  while (size < MAX_BYTES) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  reader.cancel().catch(() => {});
  return Buffer.concat(chunks).toString("utf8");
}

export function createLinkPreviews({ fetchImpl = fetch } = {}) {
  const cache = new Map();

  async function load(url) {
    const response = await fetchImpl(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        "user-agent": "keystroke link preview",
        accept: "text/html,application/xhtml+xml",
      },
    });
    if (!response.ok) throw new Error(`${response.status}`);
    const type = response.headers.get("content-type") || "";
    if (!type.includes("html")) {
      return parsePreview("", response.url || url);
    }
    return parsePreview(await readCapped(response), response.url || url);
  }

  return {
    preview(url) {
      if (!cache.has(url)) {
        const pending = load(url).catch((error) => {
          cache.delete(url);
          throw error;
        });
        cache.set(url, pending);
      }
      return cache.get(url);
    },
  };
}

export function validPreviewUrl(value) {
  try {
    const url = new URL(value);
    return /^https?:$/.test(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}
