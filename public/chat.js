import { api } from "./api.js";
import { DRAFT_PROMPT, draftMessage } from "./prompts.js";
import { publishedPosts } from "./published.js";
import {
  isRunning,
  newId,
  recoverThread,
  renderThread,
  runThread,
  shortModel,
  stopThread,
} from "./threads.js";

const $ = (id) => document.getElementById(id);
const UI_KEY = "keystroke.chat";

let ctx = null;
let modelsLoaded = false;
let ui = { width: 400, ...readUi() };

function readUi() {
  try {
    return JSON.parse(localStorage.getItem(UI_KEY)) ?? {};
  } catch {
    return {};
  }
}

export function saveUi(patch) {
  ui = { ...ui, ...patch };
  try {
    localStorage.setItem(UI_KEY, JSON.stringify(ui));
  } catch {}
}

export function uiState() {
  return ui;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function words(text) {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function chat() {
  const session = ctx.session();
  if (!session.chat?.tabs?.length) {
    const tabs = ctx.config().models.map((model) => ({
      id: newId(),
      model,
      messages: [],
    }));
    session.chat = { tabs, active: tabs[0].id };
  }
  return session.chat;
}

function activeTab() {
  const state = chat();
  return state.tabs.find((t) => t.id === state.active) ?? state.tabs[0];
}

function rememberModels() {
  const models = [
    ...new Set(
      chat()
        .tabs.map((t) => t.model)
        .filter(Boolean),
    ),
  ];
  if (models.length) api.put("/api/config", { models }).catch(() => {});
}

function renderTabs() {
  const state = chat();
  const bar = $("model-tabs");
  bar.replaceChildren();
  for (const tab of state.tabs) {
    const button = el("button", "tab");
    button.classList.toggle("active", tab.id === state.active);
    button.title = tab.model;
    if (isRunning(tab.id)) button.append(el("span", "dot"));
    button.append(el("span", "tab-name", shortModel(tab.model) || "model"));
    if (tab.messages.length && !isRunning(tab.id)) {
      button.append(el("span", "tab-count", String(replies(tab))));
    }
    button.addEventListener("click", () => {
      state.active = tab.id;
      ctx.persist();
      render();
    });
    if (state.tabs.length > 1) {
      const close = el("span", "tab-close", "×");
      close.title = "close tab";
      close.addEventListener("click", (event) => {
        event.stopPropagation();
        stopThread(tab.id);
        state.tabs = state.tabs.filter((t) => t.id !== tab.id);
        if (state.active === tab.id) state.active = state.tabs[0].id;
        ctx.persist();
        rememberModels();
        render();
      });
      button.append(close);
    }
    bar.append(button);
  }
  const add = el("button", "tab add", "+");
  add.title = "add a model tab";
  add.addEventListener("click", addTab);
  bar.append(add);
}

function replies(tab) {
  return tab.messages.filter((m) => m.role === "assistant" && m.content).length;
}

function addTab() {
  const state = chat();
  const used = new Set(state.tabs.map((t) => t.model));
  const model =
    ctx.config().models.find((m) => !used.has(m)) ?? activeTab().model;
  const tab = { id: newId(), model, messages: [] };
  state.tabs.push(tab);
  state.active = tab.id;
  ctx.persist();
  render();
  $("tab-model").focus();
  $("tab-model").select();
}

function renderComposer() {
  const tab = activeTab();
  const running = isRunning(tab.id);
  $("draft-send").textContent = running ? "stop" : "send";
  $("draft-send").classList.toggle("primary", !running);
  $("draft-send-all").disabled = chat().tabs.every((t) => isRunning(t.id));
  const posts = publishedPosts().length;
  $("draft-attach-words").textContent = posts
    ? `${words(ctx.draft().content)} words · ${posts} post digest${posts === 1 ? "" : "s"} as context`
    : `${words(ctx.draft().content)} words`;
}

export function render() {
  if (!ctx || $("sidebar-right").hidden) return;
  const tab = activeTab();
  renderTabs();
  if (document.activeElement !== $("tab-model"))
    $("tab-model").value = tab.model;
  renderThread(
    $("draft-thread"),
    tab,
    "ask for feedback on the whole draft. each tab is a different model, so “send to all” gets you a second and third opinion side by side.",
  );
  renderComposer();
}

function prompt() {
  const text = $("draft-prompt").value.trim();
  if (!text) return null;
  const draft = ctx.draft();
  const attach = $("draft-attach").checked && draft.content.trim();
  return {
    content: text,
    sent: attach ? draftMessage(text, draft) : text,
    attached: attach ? `draft attached · ${words(draft.content)} words` : "",
  };
}

function send(tabs) {
  const message = prompt();
  if (!message) return;
  const ready = tabs.filter((t) => !isRunning(t.id));
  if (!ready.length) return;
  for (const tab of ready) {
    runThread(
      tab,
      { ...message },
      { persist: ctx.persist, onUpdate: render, task: "draft" },
    );
  }
  $("draft-prompt").value = "";
  $("draft-attach").checked = false;
}

export function sendActive() {
  const tab = activeTab();
  if (isRunning(tab.id)) stopThread(tab.id);
  else send([tab]);
}

export function sendAll() {
  send(chat().tabs);
}

export function resetComposer() {
  const empty = !activeTab().messages.length;
  $("draft-prompt").value = empty ? DRAFT_PROMPT : "";
  $("draft-attach").checked = true;
}

async function loadModels() {
  if (modelsLoaded) return;
  modelsLoaded = true;
  try {
    const models = await api.get("/api/models");
    const list = $("model-options");
    list.replaceChildren(
      ...models.map((m) => {
        const option = document.createElement("option");
        option.value = m.id;
        option.label = m.name;
        return option;
      }),
    );
  } catch {
    modelsLoaded = false;
  }
}

export function opened() {
  loadModels();
  render();
}

function startResize(event) {
  event.preventDefault();
  const sidebar = $("sidebar-right");
  const move = (e) => {
    const width = Math.min(
      Math.max(window.innerWidth - e.clientX, 300),
      Math.min(820, window.innerWidth - 360),
    );
    sidebar.style.width = `${width}px`;
  };
  const up = () => {
    document.removeEventListener("mousemove", move);
    document.removeEventListener("mouseup", up);
    document.body.classList.remove("resizing");
    saveUi({ width: sidebar.getBoundingClientRect().width });
  };
  document.body.classList.add("resizing");
  document.addEventListener("mousemove", move);
  document.addEventListener("mouseup", up);
}

export function sessionChanged() {
  if (!ctx) return;
  for (const tab of ctx.session().chat?.tabs ?? []) recoverThread(tab);
  resetComposer();
  render();
}

export function initChat(options) {
  ctx = options;
  $("sidebar-right").style.width = `${ui.width}px`;
  $("ai-missing").hidden = ctx.aiConfigured;
  $("resizer").addEventListener("mousedown", startResize);
  $("draft-composer").addEventListener("submit", (event) => {
    event.preventDefault();
    sendActive();
  });
  $("draft-send-all").addEventListener("click", sendAll);
  $("draft-prompt").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      if (event.shiftKey) sendAll();
      else sendActive();
    }
  });
  $("tab-model").addEventListener("change", () => {
    const value = $("tab-model").value.trim();
    if (!value) return;
    activeTab().model = value;
    ctx.persist();
    rememberModels();
    render();
  });
  $("tab-clear").addEventListener("click", () => {
    const tab = activeTab();
    stopThread(tab.id);
    tab.messages = [];
    ctx.persist();
    resetComposer();
    render();
  });
  sessionChanged();
  if (!$("sidebar-right").hidden) opened();
}
