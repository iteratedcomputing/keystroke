import {
  closeIdea,
  ideaOpen,
  initIdea,
  openIdea,
  researchBeside,
} from "./idea.js";
import { marked } from "/vendor/marked.esm.js";
import { api } from "./api.js";
import {
  initChat,
  opened as chatOpened,
  render as renderChat,
  saveUi,
  sessionChanged as chatSessionChanged,
  uiState,
} from "./chat.js";
import {
  askSelection,
  editorEdited,
  initPassages,
  opened as passagesOpened,
  renderHighlights,
  sessionChanged as passagesSessionChanged,
} from "./passages.js";
import { displayPath, folderPicked, initLeftSidebar } from "./sidebar-left.js";
import { initPosts, postsChanged, refreshPosts } from "./posts.js";
import { applyEdit, linkEdit } from "./editing.js";
import { createEditor } from "./editor.js";
import { initSuggestions, renderSuggestions } from "./suggestions.js";
import { onThreadDone, onThreadsChanged, stopThread } from "./threads.js";
import {
  blankSession,
  closeTab as withoutTab,
  isBlank,
  loadTabs,
  tabLabel,
  tabWithFile,
} from "./tabs.js";
import { initUsage, refreshUsage } from "./usage.js";
import {
  initPunchList,
  render as renderProof,
  sessionChanged as proofSessionChanged,
} from "./punchlist.js";
import { initPublished } from "./published.js";
import { substackHtml, substackParts } from "./copy.js";
import { initVoice, listening, spaceStartsVoice, startVoice } from "./voice.js";
import { closeFind, findEdited, initFind, openFind, step } from "./find.js";

const SESSION_KEY = "keystroke.session";
const TABS_KEY = "keystroke.tabs";
const LAYOUT_KEY = "keystroke.layout";
const DURATIONS = [10, 15, 30, 45, 60];

const $ = (id) => document.getElementById(id);
const editor = createEditor($("editor"), {
  keys: [{ key: "Mod-k", run: () => (insertLink(), true) }],
});
const screens = ["setup", "select", "write", "done"];

let status = null;
let session = null;
let tabState = null;
let ticker = null;
let submitting = false;
let saveDir = "";
let layout = { left: false, right: false, ...loadJson(LAYOUT_KEY) };

function loadJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? {};
  } catch {
    return {};
  }
}

function saveLayout() {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
  } catch {}
}

function writing() {
  return !$("screen-write").hidden;
}

function applyLayout() {
  const on = writing();
  $("sidebar-left").hidden = !(on && layout.left);
  $("toggle-left").hidden = !on;
  $("toggle-left").classList.toggle("active", layout.left);
  const rightWasHidden = $("sidebar-right").hidden;
  $("sidebar-right").hidden = !(on && layout.right);
  $("toggle-right").hidden = !on;
  $("toggle-right").classList.toggle("active", layout.right);
  if (rightWasHidden && !$("sidebar-right").hidden) {
    passagesOpened();
    chatOpened();
  }
}

function toggleRight(force) {
  layout.right = force ?? !layout.right;
  saveLayout();
  applyLayout();
}

function toggleLeft() {
  layout.left = !layout.left;
  saveLayout();
  applyLayout();
  if (layout.left) {
    refreshPosts();
    refreshUsage();
  }
}

function timed() {
  return Boolean(session?.deadline);
}

function show(name) {
  for (const screen of screens) {
    $(`screen-${screen}`).hidden = screen !== name;
  }
  const writing = name === "write";
  $("timer").hidden = !(writing && timed());
  $("preview-toggle").hidden = !writing;
  $("copy-substack").hidden = !writing;
  if (!writing) closeCopyMenu();
  $("ship-now").hidden = !(writing && timed());
  for (const id of ["new-post", "save", "start-timer"]) {
    $(id).hidden = !(writing && !timed());
  }
  $("publish").hidden = !(writing && !timed() && status?.hook.configured);
  applyLayout();
}

function loadSession() {
  try {
    return JSON.parse(localStorage.getItem(SESSION_KEY));
  } catch {
    return null;
  }
}

function saveSession() {
  tabState.active = session.id;
  try {
    localStorage.setItem(TABS_KEY, JSON.stringify(tabState));
  } catch {}
}

function sessionSwapped() {
  saveSession();
  chatSessionChanged();
  passagesSessionChanged();
  proofSessionChanged();
  renderSuggestions();
  renderTabs();
}

function resetSession() {
  const fresh = blankSession(session.id);
  tabState.tabs = tabState.tabs.map((t) => (t.id === session.id ? fresh : t));
  session = fresh;
  sessionSwapped();
}

function threadIds(tab) {
  return [
    ...(tab.chat?.tabs ?? []).map((t) => t.id),
    ...(tab.notes ?? []).map((n) => n.id),
    ...(tab.proof ? [tab.proof.id] : []),
  ];
}

function renderTabs() {
  const bar = $("doc-tabs");
  bar.hidden = tabState.tabs.length < 2;
  bar.replaceChildren(
    ...tabState.tabs.map((tab) => {
      const item = document.createElement("div");
      item.className = `doc-tab${tab.id === session.id ? " active" : ""}${tab.dirty ? " dirty" : ""}`;
      const open = document.createElement("button");
      open.className = "doc-tab-open";
      open.textContent = tabLabel(tab);
      open.title =
        Object.values(tab.files).map(displayPath).join("\n") || "not saved yet";
      open.addEventListener("click", () => activate(tab.id));
      const close = document.createElement("button");
      close.className = "doc-tab-close";
      close.textContent = "×";
      close.title = tab.dirty ? "save and close" : "close";
      close.addEventListener("click", () => closeTab(tab.id));
      item.append(open, close);
      return item;
    }),
  );
}

function activate(id) {
  if (timed()) return;
  closeIdea();
  if (id === session.id) return;
  const tab = tabState.tabs.find((t) => t.id === id);
  if (!tab) return;
  session = tab;
  sessionSwapped();
  renderWrite();
}

function openTab(tab) {
  closeIdea();
  if (isBlank(session)) {
    tabState.tabs = tabState.tabs.map((t) => (t.id === session.id ? tab : t));
  } else {
    const index = tabState.tabs.findIndex((t) => t.id === session.id);
    tabState.tabs.splice(index + 1, 0, tab);
  }
  session = tab;
  sessionSwapped();
  renderWrite();
}

async function closeTab(id) {
  const tab = tabState.tabs.find((t) => t.id === id);
  if (!tab || (tab.id === session.id && timed())) return;
  if (tab.dirty && !(await save(tab))) return;
  for (const thread of threadIds(tab)) stopThread(thread);
  tabState = withoutTab(tabState, id);
  if (session.id === id) {
    session = tabState.tabs.find((t) => t.id === tabState.active);
    sessionSwapped();
    renderWrite();
  } else {
    saveSession();
    renderTabs();
    updateSaveStatus();
  }
}

function cycleTab(step) {
  const index = tabState.tabs.findIndex((t) => t.id === session.id);
  const next =
    tabState.tabs[(index + step + tabState.tabs.length) % tabState.tabs.length];
  activate(next.id);
}

async function fetchStatus() {
  return (await fetch("/api/status")).json();
}

function renderSetup() {
  $("setup-snippet").textContent = [
    "cat > hook <<'EOF'",
    "#!/bin/sh",
    'echo "publishing $1"',
    "EOF",
    "chmod +x hook",
    "",
    ...status.hook.hooks.map(
      (h) => `# looked for: ${h.path} (${h.reason || "ok"})`,
    ),
    "# or point elsewhere: export KEYSTROKE_HOOK=/path/to/hook",
    "# chain hooks with colons: export KEYSTROKE_HOOK=./prepare:./publish",
  ].join("\n");
  show("setup");
}

function renderSelect() {
  const container = $("durations");
  container.replaceChildren();
  for (const minutes of DURATIONS) {
    const button = document.createElement("button");
    button.innerHTML = `${minutes}<small>min</small>`;
    button.addEventListener("click", () => startTimer(minutes));
    container.append(button);
  }
  show("select");
}

function startTimer(minutes) {
  session.deadline = Date.now() + minutes * 60_000;
  session.durationMinutes = minutes;
  saveSession();
  renderWrite();
}

function renderWrite() {
  clearInterval(ticker);
  $("title").value = session.title;
  editor.value = session.content;
  $("title").disabled = false;
  editor.disabled = false;
  editor.placeholder = timed()
    ? "start typing. the clock is running."
    : "start typing.";
  updateWordCount();
  updatePreview();
  updateSaveStatus();
  renderHighlights();
  renderSuggestions();
  closeFind();
  show("write");
  editor.focus();
  if (timed()) {
    tick();
    ticker = setInterval(tick, 250);
  }
}

function tick() {
  const remaining = session.deadline - Date.now();
  if (remaining <= 0) {
    $("timer").textContent = "00:00";
    submit("time");
    return;
  }
  const totalSeconds = Math.ceil(remaining / 1000);
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, "0");
  const seconds = String(totalSeconds % 60).padStart(2, "0");
  $("timer").textContent = `${minutes}:${seconds}`;
  $("timer").classList.toggle("urgent", totalSeconds <= 60);
}

function updateWordCount() {
  const words = editor.value.trim().split(/\s+/).filter(Boolean).length;
  $("word-count").textContent = `${words} word${words === 1 ? "" : "s"}`;
}

function updatePreview() {
  if (!$("preview").hidden) {
    $("preview").innerHTML = marked.parse(editor.value);
  }
}

function updateSaveStatus() {
  const files = Object.values(session.files);
  const state = session.dirty ? "edited since save" : "saved";
  const where =
    files.length === 1 ? displayPath(files[0]) : `${files.length} folders`;
  $("save-status").textContent = files.length ? `${state} · ${where}` : "";
  $("save-status").title = files.map(displayPath).join("\n");
  postsChanged({
    title: session.title,
    files: session.files,
    dirty: session.dirty,
    destination: saveDir,
    elsewhere: tabState.tabs
      .filter((t) => t.id !== session.id)
      .flatMap((t) => Object.values(t.files)),
  });
}

async function save(tab = session) {
  if (!tab.content.trim() && !tab.title.trim()) return true;
  try {
    const res = await fetch("/api/save", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: tab.title,
        content: tab.content,
        files: tab.files,
      }),
    });
    const body = await res.json();
    if (!res.ok) throw new Error(body.error);
    tab.files = body.files;
    tab.dirty = false;
    saveSession();
    updateSaveStatus();
    renderTabs();
    refreshPosts();
    return true;
  } catch (error) {
    $("save-status").textContent = `save failed: ${error.message}`;
    return false;
  }
}

async function openDraft(file) {
  if (timed()) return;
  const existing = tabWithFile(tabState, file);
  if (existing) {
    activate(existing.id);
    return;
  }
  let draft;
  try {
    draft = await api.get(`/api/drafts/file?path=${encodeURIComponent(file)}`);
  } catch (error) {
    $("save-status").textContent = `couldn't open: ${error.message}`;
    return;
  }
  openTab({
    ...blankSession(),
    title: draft.title,
    content: draft.content,
    files: { [draft.path.slice(0, draft.path.lastIndexOf("/"))]: draft.path },
  });
}

function draftRenamed(from, to) {
  for (const tab of tabState.tabs) {
    for (const [dir, file] of Object.entries(tab.files)) {
      if (file === from) tab.files[dir] = to;
    }
  }
  saveSession();
  renderTabs();
  updateSaveStatus();
}

async function draftTrashed(file) {
  const holding = tabState.tabs.filter((t) =>
    Object.values(t.files).includes(file),
  );
  for (const tab of holding) {
    for (const [dir, held] of Object.entries(tab.files)) {
      if (held === file) delete tab.files[dir];
    }
    if (!tab.dirty) await closeTab(tab.id);
  }
  saveSession();
  renderTabs();
  updateSaveStatus();
}

function newPost(title = "") {
  if (timed()) return;
  openTab({ ...blankSession(), title });
}

function requestTimer() {
  if (!status.hook.configured) {
    renderSetup();
    return;
  }
  renderSelect();
}

async function submit(reason) {
  if (submitting) return;
  submitting = true;
  clearInterval(ticker);
  $("title").disabled = true;
  editor.disabled = true;

  const { title, content, durationMinutes } = session;
  if (!content.trim()) {
    resetSession();
    renderDone({
      ok: false,
      heading: "nothing to ship",
      message: "the clock ran out on an empty page. that happens.",
    });
    submitting = false;
    return;
  }

  $("done-heading").textContent =
    reason === "time" ? "time. shipping..." : "shipping...";
  $("done-heading").classList.remove("failed");
  $("done-message").textContent = "";
  $("done-output").hidden = true;
  show("done");
  $("write-again").hidden = true;

  let result;
  try {
    const res = await fetch("/api/submit", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ title, content, durationMinutes }),
    });
    result = await res.json();
  } catch (error) {
    result = { ok: false, error: String(error) };
  }

  const output = (result.hooks ?? [])
    .map((h) => {
      if (h.skipped) return `$ ${h.path}\n(skipped)`;
      const body = [h.stdout, h.stderr].filter(Boolean).join("").trim();
      return `$ ${h.path}\n${body || "(no output)"}`;
    })
    .join("\n\n");

  if (result.ok) {
    resetSession();
    renderDone({
      ok: true,
      heading: "shipped",
      message: `your post is out of your hands now. draft kept at ${result.file}.`,
      output,
    });
  } else {
    const failed = (result.hooks ?? []).find((h) => !h.ok && !h.skipped);
    renderDone({
      ok: false,
      heading: failed ? "hook failed" : "something broke",
      message: result.file
        ? `${failed.path} exited ${failed.timedOut ? "by timeout" : failed.code}. your words are safe at ${result.file}. fix the hook and ship it by hand.`
        : (result.error ?? "could not reach the server."),
      output,
    });
    resetSession();
  }
  submitting = false;
}

function renderDone({ ok, heading, message, output }) {
  $("done-heading").textContent = heading;
  $("done-heading").classList.toggle("failed", !ok);
  $("done-message").textContent = message;
  $("done-output").textContent = output || "";
  $("done-output").hidden = !output;
  $("write-again").hidden = false;
  show("done");
}

function insertLink() {
  if (editor.disabled || !editor.focused) return;
  const { selectionStart, selectionEnd, value } = editor;
  applyEdit(editor, linkEdit(value, selectionStart, selectionEnd));
}

function togglePreview() {
  const preview = $("preview");
  preview.hidden = !preview.hidden;
  $("panes").classList.toggle("split", !preview.hidden);
  $("preview-toggle").classList.toggle("active", !preview.hidden);
  updatePreview();
}

$("preview-toggle").addEventListener("click", togglePreview);

async function writeClipboard({ html, text }) {
  const bridge = window.webkit?.messageHandlers?.keystroke;
  if (bridge) {
    bridge.postMessage({ type: "copy", html: html || "", text });
    return;
  }
  if (html && window.ClipboardItem) {
    await navigator.clipboard.write([
      new ClipboardItem({
        "text/html": new Blob([html], { type: "text/html" }),
        "text/plain": new Blob([text], { type: "text/plain" }),
      }),
    ]);
    return;
  }
  await navigator.clipboard.writeText(text);
}

function substackDraft() {
  const parts = substackParts({
    title: session.title,
    content: editor.value,
  });
  return {
    ...parts,
    seo: session.seo || "",
    html: substackHtml(marked.parse(parts.body)),
  };
}

function showCopyButtons(draft) {
  for (const button of $("copy-menu").querySelectorAll("[data-copy]")) {
    const part = button.dataset.copy;
    button.hidden = part !== "body" && !draft[part];
    button.title = part === "body" ? "" : draft[part];
  }
  $("write-seo").textContent = draft.seo
    ? "rewrite seo description"
    : "write seo description";
}

async function writeSeo() {
  const draft = substackDraft();
  const note = $("copy-note");
  const button = $("write-seo");
  button.disabled = true;
  note.textContent = "writing an seo description…";
  try {
    const { description } = await api.post("/api/seo", {
      title: draft.title,
      subtitle: draft.subtitle,
      body: draft.body,
    });
    session.seo = description;
    saveSession();
    showCopyButtons(substackDraft());
    note.textContent = description;
    button.disabled = false;
    await copyPart("seo");
  } catch (error) {
    note.textContent = `couldn't write one: ${error.message}`;
  } finally {
    button.disabled = false;
  }
}

async function copyPart(part) {
  const draft = substackDraft();
  const note = $("copy-note");
  try {
    if (part === "body") {
      await writeClipboard({ html: draft.html, text: draft.body });
      const words = draft.body.split(/\s+/).filter(Boolean).length;
      note.textContent = `copied ${words} words as rich text. paste into the substack body.`;
    } else {
      await writeClipboard({ text: draft[part] });
      note.textContent =
        part === "seo"
          ? `copied seo description (${draft.seo.length} characters): ${draft.seo}`
          : `copied ${part}: ${draft[part]}`;
    }
  } catch (error) {
    note.textContent = `copy failed: ${error.message}`;
  }
}

function closeCopyMenu() {
  $("copy-menu").hidden = true;
  $("copy-substack").classList.remove("active");
}

function copyForSubstack() {
  if (!writing()) return;
  showCopyButtons(substackDraft());
  $("copy-menu").hidden = false;
  $("copy-substack").classList.add("active");
  copyPart("body");
}

$("copy-substack").addEventListener("click", () =>
  $("copy-menu").hidden ? copyForSubstack() : closeCopyMenu(),
);
$("copy-menu").addEventListener("click", (event) => {
  if (event.target.closest("#write-seo")) {
    writeSeo();
    return;
  }
  const part = event.target.closest("[data-copy]")?.dataset.copy;
  if (part) copyPart(part);
});
document.addEventListener("mousedown", (event) => {
  if (!event.target.closest(".copy-wrap")) closeCopyMenu();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") closeCopyMenu();
});

window.keystroke = {
  save: () => !$("screen-write").hidden && !timed() && save(),
  newPost: () => !$("screen-write").hidden && !timed() && newPost(),
  closeTab: () => {
    if (ideaOpen()) closeIdea();
    else if (!$("screen-write").hidden && !timed()) closeTab(session.id);
  },
  toggleLeft: () => writing() && toggleLeft(),
  toggleRight: () => writing() && toggleRight(),
  askSelection: () => writing() && askSelection(),
  insertLink: () => writing() && insertLink(),
  find: () => writing() && openFind(),
  findNext: () => writing() && step(1),
  findPrevious: () => writing() && step(-1),
  folderPicked,
  togglePreview: () => !$("screen-write").hidden && togglePreview(),
  nextTab: () => writing() && !timed() && cycleTab(1),
  previousTab: () => writing() && !timed() && cycleTab(-1),
  copyForSubstack,
  draftsDir: () => status?.draftsDir,
};

$("ship-now").addEventListener("click", () => submit("manual"));
$("publish").addEventListener("click", () => submit("manual"));
$("save").addEventListener("click", save);
$("new-post").addEventListener("click", () => newPost());
$("toggle-left").addEventListener("click", toggleLeft);
$("toggle-right").addEventListener("click", () => toggleRight());
$("start-timer").addEventListener("click", requestTimer);
$("select-back").addEventListener("click", renderWrite);
$("setup-back").addEventListener("click", renderWrite);
$("write-again").addEventListener("click", () =>
  session ? renderWrite() : location.reload(),
);

$("recheck").addEventListener("click", async () => {
  status = await fetchStatus();
  if (status.hook.configured) renderSelect();
  else renderSetup();
});

function edited() {
  const before = session.content;
  session.title = $("title").value;
  session.content = editor.value;
  editorEdited(before, session.content);
  session.dirty = true;
  saveSession();
  renderTabs();
  updateWordCount();
  updatePreview();
  updateSaveStatus();
  findEdited();
  renderSuggestions();
  renderChat();
}

initFind(editor);

$("title").addEventListener("input", edited);
editor.onInput(edited);

document.addEventListener("keydown", (event) => {
  if (event.key !== " " || event.defaultPrevented || event.repeat) return;
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
  if (!writing() || listening() || !spaceStartsVoice(document.activeElement)) {
    return;
  }
  event.preventDefault();
  startVoice();
});

document.addEventListener("keydown", (event) => {
  if (event.defaultPrevented) return;
  if (!event.metaKey && !event.ctrlKey) return;
  if (!writing()) return;
  const key = event.key.toLowerCase();
  if (key === "b" && !event.shiftKey) {
    event.preventDefault();
    toggleLeft();
    return;
  }
  if (key === "k") {
    event.preventDefault();
    if (event.shiftKey) askSelection();
    else insertLink();
    return;
  }
  if (key === "p" && !event.shiftKey) {
    event.preventDefault();
    togglePreview();
    return;
  }
  if (key === "f" && !event.shiftKey) {
    event.preventDefault();
    openFind();
    return;
  }
  if (key === "g") {
    event.preventDefault();
    step(event.shiftKey ? -1 : 1);
    return;
  }
  if (key === "c" && event.shiftKey) {
    event.preventDefault();
    copyForSubstack();
    return;
  }
  if (key === "l" && !event.shiftKey) {
    event.preventDefault();
    toggleRight();
    return;
  }
  if (timed()) return;
  if (event.ctrlKey && !event.metaKey && event.key === "Tab") {
    event.preventDefault();
    cycleTab(event.shiftKey ? -1 : 1);
    return;
  }
  if (
    event.shiftKey &&
    (event.code === "BracketRight" || event.code === "BracketLeft")
  ) {
    event.preventDefault();
    cycleTab(event.code === "BracketRight" ? 1 : -1);
    return;
  }
  if (key === "s") {
    event.preventDefault();
    save();
  } else if (key === "n" && event.shiftKey) {
    event.preventDefault();
    newPost();
  }
});

window.addEventListener("beforeunload", (event) => {
  if (timed() && !submitting) event.preventDefault();
});

async function init() {
  try {
    status = await fetchStatus();
  } catch {
    renderDone({
      ok: false,
      heading: "server unreachable",
      message: "is `make dev` still running?",
    });
    return;
  }
  $("version").textContent = `v${status.version}`;
  tabState = loadTabs(loadJson(TABS_KEY), loadSession());
  session = tabState.tabs.find((t) => t.id === tabState.active);
  renderTabs();
  renderWrite();
  let config;
  try {
    config = await initLeftSidebar({
      home: status.home,
      onConfig: (next) => {
        config = next;
        saveDir = next.destinations.find((d) => d.enabled)?.path ?? "";
        updateSaveStatus();
        refreshPosts();
      },
      onWriteIdea: (idea) => {
        if (timed()) return;
        newPost(idea.title);
      },
      onOpenIdea: (id) => !timed() && openIdea(id),
      onResearchBeside: (id) => !timed() && researchBeside(id),
    });
  } catch (error) {
    console.error("sidebar", error);
    return;
  }
  initIdea({
    onEdit: (file) => openDraft(file),
    onWrite: (idea) => newPost(idea.title),
    onError: (message) => ($("save-status").textContent = message),
  });
  initPosts({
    onOpen: openDraft,
    onCreated: ({ title, files }) =>
      !timed() && openTab({ ...blankSession(), title, files }),
    onRenamed: draftRenamed,
    onTrashed: draftTrashed,
  });
  initChat({
    session: () => session,
    persist: saveSession,
    draft: () => ({ title: session.title, content: session.content }),
    config: () => config,
    aiConfigured: status.ai.configured,
  });
  initPassages({
    editor,
    session: () => session,
    persist: saveSession,
    draft: () => ({ title: session.title, content: session.content }),
    config: () => config,
    openRight: () => toggleRight(true),
    ui: uiState,
    setUi: saveUi,
    renderDraft: renderChat,
    onMode: renderProof,
  });
  initSuggestions({
    editor,
    session: () => session,
    persist: saveSession,
    onRender: renderProof,
  });
  initPunchList({
    session: () => session,
    persist: saveSession,
    draft: () => ({ title: session.title, content: session.content }),
    config: () => config,
    setConfig: (next) => (config = next),
  });
  initPublished(status, renderChat);
  initVoice({ openRight: () => toggleRight(true) });
  onThreadsChanged(renderSuggestions);
  initUsage({ aiConfigured: status.ai.configured });
  onThreadDone(() => setTimeout(refreshUsage, 500));
  if (!$("sidebar-right").hidden) passagesOpened();
  applyLayout();
}

init();
