import { api } from "./api.js";
import { copyText, openMenu } from "./context-menu.js";
import { displayPath } from "./sidebar-left.js";

const $ = (id) => document.getElementById(id);
const COLLAPSED_KEY = "keystroke.posts.collapsed";

let tree = [];
let current = {
  title: "",
  files: {},
  dirty: false,
  destination: "",
  elsewhere: [],
};
let handlers = {};
let renaming = null;
let creating = false;
let collapsed = new Set(loadCollapsed());

function loadCollapsed() {
  try {
    return JSON.parse(localStorage.getItem(COLLAPSED_KEY)) ?? [];
  } catch {
    return [];
  }
}

function saveCollapsed() {
  try {
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...collapsed]));
  } catch {}
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function slug(title) {
  return (
    (title || "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "untitled"
  );
}

function day(iso) {
  const date = new Date(iso);
  const today = new Date();
  if (date.toDateString() === today.toDateString()) {
    return date.toLocaleTimeString(undefined, {
      hour: "numeric",
      minute: "2-digit",
    });
  }
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function openFiles() {
  return new Set(Object.values(current.files));
}

function renderCurrent() {
  const box = $("current-draft");
  box.replaceChildren();
  const files = Object.values(current.files);
  const title = el("p", "draft-title", current.title.trim() || "untitled");
  const where = el("p", "draft-where");
  if (!files.length) {
    box.className = "current-draft unsaved";
    const now = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    const today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
    const target = `${displayPath(current.destination)}/${today}-${slug(current.title)}.md`;
    where.append(
      el("span", "state", "not saved yet"),
      document.createTextNode(" · ⌘S saves to "),
      el("code", "", target),
    );
  } else {
    box.className = `current-draft ${current.dirty ? "edited" : "saved"}`;
    where.append(
      el("span", "state", current.dirty ? "edited since save" : "saved"),
      document.createTextNode(" · "),
      el("code", "", displayPath(files[0])),
    );
    if (files.length > 1) {
      where.append(document.createTextNode(` +${files.length - 1} more`));
    }
  }
  box.title = files.length ? files.map(displayPath).join("\n") : "";
  box.append(el("span", "dot"), title, where);
}

function toggle(dir) {
  if (collapsed.has(dir)) collapsed.delete(dir);
  else collapsed.add(dir);
  saveCollapsed();
  renderTree();
}

function showError(message) {
  $("posts-error").textContent = message || "";
  $("posts-error").hidden = !message;
}

function rootOf(file) {
  return tree
    .map((root) => root.path)
    .filter((dir) => file.startsWith(`${dir}/`))
    .sort((a, b) => b.length - a.length)[0];
}

async function reveal(target) {
  try {
    await api.post("/api/drafts/reveal", { path: target });
  } catch (error) {
    showError(`couldn't show in finder: ${error.message}`);
  }
}

function copyPath(text) {
  copyText(text).catch((error) => showError(`couldn't copy: ${error.message}`));
}

async function trash(node) {
  try {
    await api.post("/api/drafts/trash", { path: node.path });
    showError("");
    handlers.onTrashed?.(node.path);
  } catch (error) {
    showError(`couldn't delete: ${error.message}`);
  }
  refreshPosts();
}

async function commitRename(node, name) {
  renaming = null;
  const next = name.trim();
  if (!next || `${next}.md` === node.name || next === node.name) {
    renderTree();
    return;
  }
  try {
    const { path: moved } = await api.post("/api/drafts/rename", {
      path: node.path,
      name: next,
    });
    showError("");
    handlers.onRenamed?.(node.path, moved);
  } catch (error) {
    showError(`couldn't rename: ${error.message}`);
  }
  refreshPosts();
}

function startRename(node) {
  renaming = node.path;
  renderTree();
}

function fileMenu(event, node, open) {
  const root = rootOf(node.path);
  openMenu(event, [
    { note: displayPath(node.path), path: true },
    {
      label: open.has(node.path) ? "showing now" : "open",
      action: () => !open.has(node.path) && handlers.onOpen?.(node.path),
    },
    { label: "reveal in finder", action: () => reveal(node.path) },
    "-",
    { label: "copy path", action: () => copyPath(node.path) },
    {
      label: "copy relative path",
      action: () =>
        copyPath(root ? node.path.slice(root.length + 1) : node.name),
    },
    "-",
    { label: "rename…", hint: "↩", action: () => startRename(node) },
    {
      label: "delete",
      danger: true,
      action: () => [
        { note: `move “${node.name}” to the trash?` },
        { label: "move to trash", danger: true, action: () => trash(node) },
        { label: "cancel" },
      ],
    },
  ]);
}

function dirMenu(event, node) {
  openMenu(event, [
    { note: displayPath(node.path), path: true },
    { label: "reveal in finder", action: () => reveal(node.path) },
    { label: "copy path", action: () => copyPath(node.path) },
  ]);
}

function renameField(node) {
  const input = el("input", "rename");
  input.value = node.name.replace(/\.md$/, "");
  input.spellcheck = false;
  input.setAttribute("aria-label", "new file name");
  let done = false;
  const finish = (commit) => {
    if (done) return;
    done = true;
    if (commit) commitRename(node, input.value);
    else {
      renaming = null;
      renderTree();
    }
  };
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      finish(true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      finish(false);
    }
  });
  input.addEventListener("blur", () => finish(true));
  requestAnimationFrame(() => {
    input.focus();
    input.select();
  });
  return input;
}

async function commitCreate(title) {
  creating = false;
  const name = title.trim();
  if (!name) {
    renderTree();
    return;
  }
  try {
    const created = await api.post("/api/drafts/new", { title: name });
    showError("");
    handlers.onCreated?.(created);
  } catch (error) {
    showError(`couldn't create: ${error.message}`);
  }
  refreshPosts();
}

function createField() {
  const item = el("li", "file renaming creating");
  const input = el("input", "rename");
  input.placeholder = "title of the new post";
  input.spellcheck = false;
  input.setAttribute("aria-label", "new post title");
  let done = false;
  const finish = (commit) => {
    if (done) return;
    done = true;
    if (commit) commitCreate(input.value);
    else {
      creating = false;
      renderTree();
    }
  };
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      finish(true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      finish(false);
    }
  });
  input.addEventListener("blur", () => finish(false));
  requestAnimationFrame(() => input.focus());
  item.append(input);
  return item;
}

export function startCreate() {
  creating = true;
  renderTree();
}

function fileNode(node, open) {
  const tabbed = current.elsewhere.includes(node.path);
  const item = el(
    "li",
    `file${open.has(node.path) ? " current" : tabbed ? " tabbed" : ""}`,
  );
  item.addEventListener("contextmenu", (event) => fileMenu(event, node, open));
  if (renaming === node.path) {
    item.classList.add("renaming");
    item.append(renameField(node));
    return item;
  }
  const button = el("button", "open", node.title);
  button.title = `${displayPath(node.path)}\n${node.words} words${tabbed ? "\nopen in another tab" : ""}`;
  button.addEventListener("click", () => {
    if (!open.has(node.path)) handlers.onOpen?.(node.path);
  });
  item.append(button, el("span", "when", day(node.modified)));
  return item;
}

function dirNode(node, open, root) {
  const shut = collapsed.has(node.path);
  const item = el(
    "li",
    `dir${shut ? " shut" : ""}${root && !node.enabled ? " off" : ""}`,
  );
  const head = el("button", "twisty");
  head.append(el("span", "chevron"), el("span", "name", node.name));
  const files = count(node);
  if (files) head.append(el("span", "n", String(files)));
  head.title = root
    ? `${displayPath(node.path)}${node.enabled ? "" : "\nnot saving here"}`
    : displayPath(node.path);
  head.addEventListener("click", () => toggle(node.path));
  head.addEventListener("contextmenu", (event) => dirMenu(event, node));
  item.append(head);
  if (root) {
    const shown = displayPath(node.path);
    item.append(el("span", "path", shown.slice(0, shown.lastIndexOf("/") + 1)));
  }
  if (!shut) {
    const list = el("ul");
    for (const child of node.children) {
      list.append(
        child.type === "dir"
          ? dirNode(child, open, false)
          : fileNode(child, open),
      );
    }
    if (root && !node.children.length) {
      list.append(
        el(
          "li",
          "none",
          node.exists ? "no saved posts yet" : "folder not created yet",
        ),
      );
    }
    item.append(list);
  }
  return item;
}

function count(node) {
  return node.children.reduce(
    (n, child) => n + (child.type === "dir" ? count(child) : 1),
    0,
  );
}

function renderTree() {
  const list = $("posts-tree");
  const open = openFiles();
  list.replaceChildren(
    ...(creating ? [createField()] : []),
    ...tree.map((root) => dirNode(root, open, true)),
  );
  const total = tree.reduce((n, root) => n + count(root), 0);
  $("posts-count").textContent = total ? String(total) : "";
}

export async function refreshPosts() {
  try {
    tree = await api.get("/api/drafts");
    $("posts-error").hidden = true;
  } catch (error) {
    $("posts-error").textContent = `couldn't list posts: ${error.message}`;
    $("posts-error").hidden = false;
  }
  renderTree();
}

export function postsChanged(next) {
  current = { ...current, ...next };
  renderCurrent();
  renderTree();
}

export function initPosts(options) {
  handlers = options;
  $("posts-refresh").addEventListener("click", refreshPosts);
  $("posts-new").addEventListener("click", startCreate);
  renderCurrent();
  return refreshPosts();
}
