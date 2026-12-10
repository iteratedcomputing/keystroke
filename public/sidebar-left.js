import { api } from "./api.js";
import { openMenu } from "./context-menu.js";

const $ = (id) => document.getElementById(id);
const native = window.webkit?.messageHandlers?.keystroke;

let config = null;
let ideas = [];
let home = "";
let handlers = {};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function tildify(dir) {
  return home && (dir === home || dir.startsWith(`${home}/`))
    ? `~${dir.slice(home.length)}`
    : dir;
}

function showError(message) {
  $("destination-error").textContent = message || "";
  $("destination-error").hidden = !message;
}

async function saveDestinations(destinations) {
  try {
    config = await api.put("/api/config", { destinations });
    showError("");
    renderDestinations();
    handlers.onConfig?.(config);
    return true;
  } catch (error) {
    showError(error.message);
    return false;
  }
}

function renderDestinations() {
  const list = $("destinations");
  list.replaceChildren();
  const only = config.destinations.length === 1;
  for (const destination of config.destinations) {
    const item = el("li", destination.enabled ? "on" : "");
    const toggle = el("button", "check");
    toggle.title = destination.enabled
      ? "stop saving here"
      : "also save drafts here";
    toggle.setAttribute("aria-pressed", String(destination.enabled));
    toggle.addEventListener("click", () =>
      saveDestinations(
        config.destinations.map((d) =>
          d.path === destination.path ? { ...d, enabled: !d.enabled } : d,
        ),
      ),
    );
    const label = el("div", "label");
    const shown = tildify(destination.path);
    const cut = shown.lastIndexOf("/");
    label.append(
      el("span", "name", shown.slice(cut + 1) || shown),
      el("span", "path", `\u200e${shown.slice(0, cut + 1)}\u200e`),
    );
    label.title = destination.path;
    item.append(toggle, label);
    if (!only) {
      const remove = el("button", "remove", "×");
      remove.title = "forget this folder (files stay put)";
      remove.addEventListener("click", () =>
        saveDestinations(
          config.destinations.filter((d) => d.path !== destination.path),
        ),
      );
      item.append(remove);
    }
    list.append(item);
  }
}

async function addDestination(dir) {
  const trimmed = dir.trim();
  if (!trimmed) return;
  const ok = await saveDestinations([
    ...config.destinations,
    { path: trimmed, enabled: true },
  ]);
  if (ok) $("destination-input").value = "";
}

async function archiveIdea(idea) {
  await api.del(`/api/ideas/${idea.id}`);
  ideas = ideas.filter((i) => i.id !== idea.id);
  renderIdeas();
}

function renderIdeas() {
  const list = $("ideas");
  list.replaceChildren();
  for (const idea of ideas) {
    const item = el("li");
    const open = el("button", "text", idea.title);
    open.title = "open the idea: summary, outline, notes and research";
    open.addEventListener("click", () => handlers.onOpenIdea?.(idea.id));
    item.append(open);
    item.addEventListener("contextmenu", (event) =>
      openMenu(event, [
        { label: "open", action: () => handlers.onOpenIdea?.(idea.id) },
        { label: "write it →", action: () => handlers.onWriteIdea?.(idea) },
        {
          label: "research beside draft",
          action: () => handlers.onResearchBeside?.(idea.id),
        },
        "-",
        {
          label: "archive",
          danger: true,
          action: () => archiveIdea(idea),
        },
      ]),
    );
    const actions = el("div", "idea-actions");
    const date = new Date(idea.created);
    const when = el(
      "span",
      "when",
      date.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        timeZone: /^\d{4}-\d{2}-\d{2}$/.test(idea.created) ? "UTC" : undefined,
      }),
    );
    if (idea.stage) when.append(` · ${idea.stage}`);
    if (idea.research) when.append(el("span", "has-research", " · research"));
    actions.append(when);
    const write = el("button", "subtle", "write it →");
    write.title = "start a new draft from this idea";
    write.addEventListener("click", () => handlers.onWriteIdea?.(idea));
    const remove = el("button", "remove", "×");
    remove.title = "archive idea";
    remove.addEventListener("click", () => archiveIdea(idea));
    actions.append(write, remove);
    item.append(actions);
    list.append(item);
  }
  $("ideas-empty").hidden = ideas.length > 0;
  $("idea-count").textContent = ideas.length ? String(ideas.length) : "";
}

async function addIdea() {
  const input = $("idea-input");
  const title = input.value.trim();
  if (!title) return;
  const idea = await api.post("/api/ideas", { title });
  ideas = [idea, ...ideas];
  input.value = "";
  renderIdeas();
}

export function folderPicked(dir) {
  if (typeof dir === "string") addDestination(dir);
}

export function destinations() {
  return config?.destinations ?? [];
}

export function displayPath(dir) {
  return tildify(dir);
}

export async function initLeftSidebar(options) {
  handlers = options;
  home = options.home || "";
  [config, ideas] = await Promise.all([
    api.get("/api/config"),
    api.get("/api/ideas"),
  ]);
  renderDestinations();
  renderIdeas();
  handlers.onConfig?.(config);

  $("destination-form").addEventListener("submit", (event) => {
    event.preventDefault();
    addDestination($("destination-input").value);
  });
  if (native) {
    $("pick-folder").hidden = false;
    $("pick-folder").addEventListener("click", () =>
      native.postMessage({ type: "pickFolder" }),
    );
  }
  $("idea-form").addEventListener("submit", (event) => {
    event.preventDefault();
    addIdea();
  });
  $("idea-input").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      addIdea();
    }
  });
  return config;
}
