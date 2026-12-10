import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const PROFILE_POSTS = 8;
const MAX_SOURCES = 12;

export const DIGEST_PROMPT = [
  "Make a compact reference card for an essay the writer has already published, so an editor can recall it later without rereading it.",
  "Reply in markdown with exactly these sections, under 220 words in total:",
  "**Thesis:** one sentence.",
  "**Summary:** two or three sentences.",
  "**Key claims:** three to five bullets.",
  "**Best lines:** two to four of the most distinctive sentences, quoted verbatim.",
  "**Callbacks:** coined terms, recurring examples, running jokes, or promises to return to a topic. Write none if there are none.",
  "Do not describe the writer's voice; that is covered separately.",
].join("\n");

export const PROFILE_PROMPT = [
  "These essays are all by one writer. Write a voice profile an editor can use to keep new drafts sounding like them.",
  "Markdown bullets, under 180 words: tone and stance, sentence rhythm, how pieces open, are structured, and end, recurring devices and vocabulary, and what the writer avoids.",
  "Quote short phrases as evidence.",
].join("\n");

function hash(text) {
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

export function extractSources(markdown) {
  const sources = new Map();
  for (const [, title, url] of markdown.matchAll(
    /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
  )) {
    const clean = url.replace(/[?#].*$/, "");
    if (/substack\.com\/(subscribe|app|redirect)|\/subscribe$/.test(clean)) {
      continue;
    }
    if (!sources.has(clean)) sources.set(clean, { title: title.trim(), url });
  }
  return [...sources.values()].slice(0, MAX_SOURCES);
}

function essay(post) {
  return `<essay title="${post.title}" date="${post.date}">\n${post.content}\n</essay>`;
}

export function createDigests({ dir, complete, model }) {
  const cache = path.join(dir, ".digests");
  let running = null;

  async function load(name) {
    try {
      return JSON.parse(
        await readFile(path.join(cache, `${name}.json`), "utf8"),
      );
    } catch {
      return null;
    }
  }

  async function save(name, value) {
    await mkdir(cache, { recursive: true });
    await writeFile(
      path.join(cache, `${name}.json`),
      `${JSON.stringify(value, null, 2)}\n`,
    );
  }

  function profileHash(posts) {
    return hash(
      posts
        .slice(0, PROFILE_POSTS)
        .map((p) => hash(p.content))
        .join(),
    );
  }

  async function state(posts) {
    const digests = await Promise.all(
      posts.map(async (post) => {
        const stored = await load(post.id);
        return stored?.hash === hash(post.content) ? stored.digest : "";
      }),
    );
    const voice = await load("_voice");
    const profile =
      posts.length && voice?.hash === profileHash(posts) ? voice.digest : "";
    return { digests, profile };
  }

  async function refresh(posts) {
    const { digests, profile } = await state(posts);
    const chosen = await model();
    const ask = (system, user, task) =>
      complete({
        model: chosen,
        task,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      });
    const jobs = posts
      .filter((_, i) => !digests[i])
      .map(async (post) => {
        const digest = await ask(DIGEST_PROMPT, essay(post), "digest");
        await save(post.id, {
          hash: hash(post.content),
          model: chosen,
          digest,
        });
      });
    if (posts.length && !profile) {
      jobs.push(
        ask(
          PROFILE_PROMPT,
          posts.slice(0, PROFILE_POSTS).map(essay).join("\n\n"),
          "voice",
        ).then((digest) =>
          save("_voice", { hash: profileHash(posts), model: chosen, digest }),
        ),
      );
    }
    const results = await Promise.allSettled(jobs);
    const failed = results.find((r) => r.status === "rejected");
    if (failed) throw failed.reason;
  }

  return {
    get running() {
      return Boolean(running);
    },
    error: "",
    async attach(posts) {
      const { digests, profile } = await state(posts);
      return {
        posts: posts.map((post, i) => ({
          ...post,
          digest: digests[i],
          sources: extractSources(post.content),
        })),
        profile,
        pending:
          digests.filter((d) => !d).length + (posts.length && !profile ? 1 : 0),
      };
    },
    refresh(posts) {
      if (!running) {
        this.error = "";
        running = refresh(posts)
          .catch((error) => {
            this.error = error.message;
          })
          .finally(() => {
            running = null;
          });
      }
      return running;
    },
  };
}
