import { api } from "./api.js";

const $ = (id) => document.getElementById(id);

let posts = [];
let onChange = () => {};

export function publishedPosts() {
  return posts;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function render(message = "") {
  const list = $("published");
  list.replaceChildren();
  for (const post of posts) {
    const item = el("li");
    const link = el("a", "title", post.title);
    link.href = post.url;
    link.target = "_blank";
    link.rel = "noopener";
    const date = new Date(`${post.date}T12:00:00`);
    item.append(
      link,
      el(
        "span",
        "when",
        date.toLocaleDateString(undefined, { month: "short", day: "numeric" }),
      ),
    );
    list.append(item);
  }
  $("published-count").textContent = posts.length ? String(posts.length) : "";
  $("published-status").textContent =
    message || (posts.length ? "" : "no posts synced yet.");
  $("published-status").hidden = !$("published-status").textContent;
  onChange();
}

async function sync() {
  $("published-sync").disabled = true;
  $("published-sync").textContent = "syncing…";
  try {
    posts = await api.post("/api/published/sync", {});
    render();
  } catch (error) {
    render(`sync failed: ${error.message}`);
  } finally {
    $("published-sync").disabled = false;
    $("published-sync").textContent = "sync";
  }
}

export async function initPublished(status, changed) {
  if (!status.substack?.configured) return;
  onChange = changed;
  $("published-panel").hidden = false;
  $("published-sync").title = `pull posts from ${status.substack.publication}`;
  $("published-sync").addEventListener("click", sync);
  posts = await api.get("/api/published").catch(() => []);
  render();
  sync();
}
