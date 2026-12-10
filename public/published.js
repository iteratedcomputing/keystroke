import { api } from "./api.js";

const $ = (id) => document.getElementById(id);
const POLL_MS = 3000;

let state = { posts: [], profile: "", pending: 0, digesting: false };
let onChange = () => {};
let poll = null;

export function publishedPosts() {
  return state.posts;
}

export function publishedProfile() {
  return state.profile;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function digestStatus() {
  if (!state.pending) return "";
  const count = `${state.pending} summar${state.pending === 1 ? "y" : "ies"}`;
  if (state.digesting) return `writing ${count} for feedback context…`;
  if (state.error) return `summaries failed: ${state.error}. sync to retry.`;
  if (!state.ai) return "add OPENROUTER_API_KEY to summarize posts.";
  return `${count} waiting.`;
}

function render(message = "") {
  const list = $("published");
  list.replaceChildren();
  for (const post of state.posts) {
    const item = el("li");
    const link = el(post.url ? "a" : "span", "title", post.title);
    if (post.url) link.href = post.url;
    link.target = "_blank";
    link.rel = "noopener";
    link.title = post.digest || "not summarized yet";
    const date = new Date(`${post.date}T12:00:00`);
    item.append(
      link,
      el("span", `source ${post.source}`, post.source),
      el(
        "span",
        "when",
        date.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
      ),
    );
    list.append(item);
  }
  $("published-count").textContent = state.posts.length
    ? String(state.posts.length)
    : "";
  $("published-status").textContent =
    message || (state.posts.length ? digestStatus() : "no posts synced yet.");
  $("published-status").hidden = !$("published-status").textContent;
  onChange();
}

function update(next) {
  state = next;
  render();
  clearTimeout(poll);
  if (state.digesting) poll = setTimeout(refresh, POLL_MS);
}

async function refresh() {
  try {
    update(await api.get("/api/published"));
  } catch (error) {
    render(`couldn't load posts: ${error.message}`);
  }
}

async function sync() {
  $("published-sync").disabled = true;
  $("published-sync").textContent = "syncing…";
  try {
    update(await api.post("/api/published/sync", {}));
  } catch (error) {
    render(`sync failed: ${error.message}`);
  } finally {
    $("published-sync").disabled = false;
    $("published-sync").textContent = "sync";
  }
}

export async function initPublished(status, changed) {
  const substack = status.substack?.configured;
  if (!substack && !status.blog?.configured) return;
  onChange = changed;
  $("published-panel").hidden = false;
  $("published-sync").title = substack
    ? `pull posts from ${status.substack.publication} and reread your blog`
    : "reread your blog posts";
  $("published-sync").addEventListener("click", sync);
  await refresh();
  sync();
}
