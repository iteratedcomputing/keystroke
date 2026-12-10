import { noteAt, segments, shiftNotes } from "./anchors.js";
import { renderMarkdown } from "./markdown.js";
import { PASSAGE_PROMPT, passageMessage } from "./prompts.js";
import {
  isRunning,
  lastReply,
  newId,
  recoverThread,
  renderThread,
  runThread,
  shortModel,
  stopThread,
} from "./threads.js";

const $ = (id) => document.getElementById(id);

let ctx = null;
let viewId = null;
let hoverId = null;
let popoverId = null;
let hideTimer = 0;
let frame = 0;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function notes() {
  const session = ctx.session();
  session.notes ??= [];
  return session.notes;
}

function asked(note) {
  return note.messages.length > 0;
}

function find(id) {
  return notes().find((n) => n.id === id) ?? null;
}

function currentText(note) {
  return note.detached
    ? note.quote
    : ctx.session().content.slice(note.start, note.end);
}

function prune() {
  const session = ctx.session();
  session.notes = notes().filter((n) => asked(n) || n.id === viewId);
}

export function renderHighlights() {
  if (!ctx) return;
  const editor = $("editor");
  const text = editor.value;
  const visible = notes().filter((n) => asked(n) || n.id === viewId);
  const fragment = document.createDocumentFragment();
  for (const segment of segments(text.length, visible)) {
    const chunk = text.slice(segment.start, segment.end);
    if (!segment.ids.length) {
      fragment.append(chunk);
      continue;
    }
    const mark = el("mark", "", chunk);
    mark.dataset.ids = segment.ids.join(" ");
    const pending = segment.ids.every((id) => !asked(find(id)));
    mark.classList.toggle("pending", pending);
    mark.classList.toggle(
      "active",
      segment.ids.includes(viewId) || segment.ids.includes(hoverId),
    );
    fragment.append(mark);
  }
  fragment.append("\n ");
  $("backdrop").replaceChildren(fragment);
  syncBackdrop();
}

function syncBackdrop() {
  const editor = $("editor");
  const backdrop = $("backdrop");
  backdrop.style.width = `${editor.clientWidth}px`;
  backdrop.style.height = `${editor.clientHeight}px`;
  backdrop.scrollTop = editor.scrollTop;
}

export function editorEdited(before, after) {
  if (!ctx) return;
  const list = notes();
  const shifted = shiftNotes(list, before, after);
  list.forEach((note, i) => {
    note.start = shifted[i].start;
    note.end = shifted[i].end;
    if (shifted[i].detached) note.detached = true;
  });
  hideAsk();
  hidePopover();
  renderHighlights();
  renderSidebar();
}

function markFor(id) {
  return [...$("backdrop").querySelectorAll("mark")].find((m) =>
    m.dataset.ids.split(" ").includes(id),
  );
}

function scrollEditorTo(id) {
  const mark = markFor(id);
  if (!mark) return;
  const editor = $("editor");
  const top = mark.offsetTop;
  if (
    top < editor.scrollTop ||
    top > editor.scrollTop + editor.clientHeight - 60
  ) {
    editor.scrollTop = Math.max(0, top - editor.clientHeight / 3);
    syncBackdrop();
  }
}

function setMode(mode) {
  ctx.setUi({ mode });
  $("mode-draft").hidden = mode !== "draft";
  $("mode-passages").hidden = mode !== "passages";
  for (const button of document.querySelectorAll("#modes .mode")) {
    button.classList.toggle("active", button.dataset.mode === mode);
  }
  renderSidebar();
  ctx.renderDraft();
}

function openNote(id) {
  viewId = id;
  prune();
  const note = find(id);
  if (!note) {
    viewId = null;
  } else {
    $("passage-model").value = note.model;
    $("passage-prompt").value = asked(note) ? "" : PASSAGE_PROMPT;
  }
  renderHighlights();
  renderSidebar();
  if (note) scrollEditorTo(id);
}

function closeNote() {
  viewId = null;
  prune();
  renderHighlights();
  renderSidebar();
}

function renderList() {
  const list = $("passage-list");
  list.replaceChildren();
  const items = notes().filter(asked);
  $("passages-empty").hidden = items.length > 0;
  for (const note of items) {
    const item = el("button", "passage");
    item.classList.toggle("detached", Boolean(note.detached));
    item.append(el("span", "quote", currentText(note)));
    const meta = el("span", "meta");
    if (isRunning(note.id)) meta.append(el("span", "dot"));
    meta.append(el("span", "", shortModel(note.model)));
    const count = note.messages.filter((m) => m.role === "assistant").length;
    meta.append(el("span", "", `${count} repl${count === 1 ? "y" : "ies"}`));
    if (note.detached) meta.append(el("span", "removed", "text removed"));
    item.append(meta);
    item.addEventListener("click", () => openNote(note.id));
    item.addEventListener("mouseenter", () => {
      hoverId = note.id;
      renderHighlights();
    });
    item.addEventListener("mouseleave", () => {
      hoverId = null;
      renderHighlights();
    });
    list.append(item);
  }
}

function renderView(note) {
  const quote = $("passage-quote");
  quote.textContent = currentText(note);
  quote.classList.toggle("detached", Boolean(note.detached));
  if (document.activeElement !== $("passage-model")) {
    $("passage-model").value = note.model;
  }
  renderThread(
    $("passage-thread"),
    note,
    "ask anything about this passage. the whole draft goes along for context.",
  );
  const running = isRunning(note.id);
  $("passage-send").textContent = running ? "stop" : "send";
  $("passage-send").classList.toggle("primary", !running);
  $("passage-hint").textContent = asked(note) ? "" : "passage + draft attached";
}

export function renderSidebar() {
  if (!ctx) return;
  const count = notes().filter(asked).length;
  $("passage-count").textContent = count ? String(count) : "";
  if ($("sidebar-right").hidden || $("mode-passages").hidden) return;
  const note = viewId ? find(viewId) : null;
  $("passage-view").hidden = !note;
  $("passage-list").hidden = Boolean(note);
  if (note) {
    $("passages-empty").hidden = true;
    renderView(note);
  } else {
    renderList();
  }
}

function update() {
  renderSidebar();
  renderHighlights();
  if (popoverId) fillPopover(find(popoverId));
}

function sendPassage() {
  const note = find(viewId);
  if (!note) return;
  if (isRunning(note.id)) {
    stopThread(note.id);
    return;
  }
  const text = $("passage-prompt").value.trim();
  if (!text) return;
  const first = !asked(note);
  if (first && !note.detached) note.quote = currentText(note);
  runThread(
    note,
    {
      content: text,
      sent: first ? passageMessage(text, note.quote, ctx.draft()) : text,
      attached: first ? "passage + draft attached" : "",
    },
    { persist: ctx.persist, onUpdate: update },
  );
  $("passage-prompt").value = "";
}

export function askSelection() {
  if (!ctx) return false;
  const editor = $("editor");
  let { selectionStart: start, selectionEnd: end, value } = editor;
  while (start < end && /\s/.test(value[start])) start++;
  while (end > start && /\s/.test(value[end - 1])) end--;
  if (end <= start) return false;
  const note = {
    id: newId(),
    start,
    end,
    quote: value.slice(start, end),
    model: ctx.config().models[0],
    messages: [],
  };
  notes().push(note);
  hideAsk();
  ctx.openRight();
  setMode("passages");
  openNote(note.id);
  ctx.persist();
  $("passage-prompt").focus();
  $("passage-prompt").select();
  return true;
}

function showAsk(x, y) {
  const button = $("ask-button");
  button.hidden = false;
  const width = button.offsetWidth;
  button.style.left = `${Math.min(x + 10, window.innerWidth - width - 12)}px`;
  button.style.top = `${Math.min(y + 14, window.innerHeight - 44)}px`;
}

function hideAsk() {
  $("ask-button").hidden = true;
}

function hitTest(x, y) {
  for (const mark of $("backdrop").querySelectorAll("mark:not(.pending)")) {
    for (const rect of mark.getClientRects()) {
      if (
        x >= rect.left &&
        x <= rect.right &&
        y >= rect.top - 2 &&
        y <= rect.bottom + 2
      ) {
        const candidates = mark.dataset.ids
          .split(" ")
          .map(find)
          .filter((n) => n && asked(n));
        candidates.sort((a, b) => a.end - a.start - (b.end - b.start));
        if (candidates[0]) return { note: candidates[0], rect };
      }
    }
  }
  return null;
}

function fillPopover(note) {
  if (!note) return hidePopover();
  const popover = $("popover");
  popover.replaceChildren();
  const head = el("div", "popover-head");
  head.append(el("span", "model", shortModel(note.model)));
  const replies = note.messages.filter((m) => m.role === "assistant").length;
  head.append(el("span", "", `${replies} repl${replies === 1 ? "y" : "ies"}`));
  popover.append(head);
  const body = el("div", "md");
  const reply = lastReply(note);
  if (reply) body.innerHTML = renderMarkdown(reply.content);
  else body.append(el("span", "empty", "thinking…"));
  popover.append(body);
  const open = el("button", "subtle", "open thread →");
  open.addEventListener("click", () => {
    hidePopover();
    ctx.openRight();
    setMode("passages");
    openNote(note.id);
  });
  popover.append(open);
}

function showPopover(note, rect) {
  clearTimeout(hideTimer);
  const popover = $("popover");
  if (popoverId !== note.id) {
    popoverId = note.id;
    fillPopover(note);
  }
  popover.hidden = false;
  const width = popover.offsetWidth;
  const height = popover.offsetHeight;
  const left = Math.max(
    12,
    Math.min(rect.left, window.innerWidth - width - 12),
  );
  const below = rect.bottom + 8;
  const top =
    below + height > window.innerHeight - 12
      ? Math.max(12, rect.top - height - 8)
      : below;
  popover.style.left = `${left}px`;
  popover.style.top = `${top}px`;
}

function hidePopover() {
  clearTimeout(hideTimer);
  popoverId = null;
  $("popover").hidden = true;
}

function scheduleHide() {
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    if (!$("popover").matches(":hover")) hidePopover();
  }, 220);
}

function onMouseMove(event) {
  const { clientX, clientY } = event;
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    const hit = hitTest(clientX, clientY);
    if (hit) showPopover(hit.note, hit.rect);
    else if (popoverId) scheduleHide();
  });
}

function onMouseUp(event) {
  const editor = $("editor");
  setTimeout(() => {
    if (editor.selectionEnd - editor.selectionStart > 1) {
      showAsk(event.clientX, event.clientY);
      return;
    }
    hideAsk();
    if ($("sidebar-right").hidden) return;
    const note = noteAt(notes().filter(asked), editor.selectionStart);
    if (note && note.id !== viewId) {
      setMode("passages");
      openNote(note.id);
    }
  });
}

export function sessionChanged() {
  if (!ctx) return;
  viewId = null;
  hoverId = null;
  hidePopover();
  hideAsk();
  for (const note of notes()) recoverThread(note);
  prune();
  renderHighlights();
  renderSidebar();
}

export function opened() {
  if (!ctx) return;
  setMode(ctx.ui().mode === "passages" ? "passages" : "draft");
}

export function initPassages(options) {
  ctx = options;
  const editor = $("editor");
  editor.addEventListener("scroll", () => {
    syncBackdrop();
    hidePopover();
    hideAsk();
  });
  editor.addEventListener("mousemove", onMouseMove);
  editor.addEventListener("mouseleave", scheduleHide);
  editor.addEventListener("mouseup", onMouseUp);
  editor.addEventListener("keydown", hideAsk);
  new ResizeObserver(syncBackdrop).observe(editor);
  $("popover").addEventListener("mouseleave", scheduleHide);
  $("ask-button").addEventListener("mousedown", (event) =>
    event.preventDefault(),
  );
  $("ask-button").addEventListener("click", askSelection);
  for (const button of document.querySelectorAll("#modes .mode")) {
    button.addEventListener("click", () => {
      if (button.dataset.mode === "passages" && viewId) closeNote();
      setMode(button.dataset.mode);
    });
  }
  $("passage-back").addEventListener("click", closeNote);
  $("passage-delete").addEventListener("click", () => {
    stopThread(viewId);
    const session = ctx.session();
    session.notes = notes().filter((n) => n.id !== viewId);
    viewId = null;
    ctx.persist();
    renderHighlights();
    renderSidebar();
  });
  $("passage-model").addEventListener("change", () => {
    const note = find(viewId);
    const value = $("passage-model").value.trim();
    if (!note || !value) return;
    note.model = value;
    ctx.persist();
    renderSidebar();
  });
  $("passage-composer").addEventListener("submit", (event) => {
    event.preventDefault();
    sendPassage();
  });
  $("passage-prompt").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      event.preventDefault();
      sendPassage();
    }
  });
  sessionChanged();
}
