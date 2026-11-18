import { noteAt, shiftNotes } from "./anchors.js";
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
  const visible = notes().filter((n) => asked(n) || n.id === viewId);
  ctx.editor.setMarks(
    "passages",
    visible.map((note) => ({
      from: note.start,
      to: note.end,
      className: [
        "passage-mark",
        asked(note) ? "" : "pending",
        note.id === viewId || note.id === hoverId ? "active" : "",
      ]
        .filter(Boolean)
        .join(" "),
    })),
  );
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

function scrollEditorTo(id) {
  const note = find(id);
  if (note && !note.detached) ctx.editor.scrollTo(note.start);
}

function setMode(mode) {
  ctx.setUi({ mode });
  for (const body of document.querySelectorAll("#sidebar-right .mode-body")) {
    body.hidden = body.id !== `mode-${mode}`;
  }
  for (const button of document.querySelectorAll("#modes .mode")) {
    button.classList.toggle("active", button.dataset.mode === mode);
  }
  renderSidebar();
  ctx.renderDraft();
  ctx.onMode?.(mode);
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
    { persist: ctx.persist, onUpdate: update, task: "passage" },
  );
  $("passage-prompt").value = "";
}

export function askSelection() {
  if (!ctx) return false;
  let { selectionStart: start, selectionEnd: end, value } = ctx.editor;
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
  hidePopover();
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
  const pos = ctx.editor.posAt(x, y);
  if (pos === null) return null;
  const candidates = notes().filter(
    (n) => asked(n) && !n.detached && n.start <= pos && pos < n.end,
  );
  if (!candidates.length) return null;
  candidates.sort((a, b) => a.end - a.start - (b.end - b.start));
  const note = candidates[0];
  const start = ctx.editor.coordsAt(note.start);
  const end = ctx.editor.coordsAt(note.end);
  if (!start || !end) return null;
  const sameLine = Math.abs(start.top - end.top) < 2;
  return {
    note,
    rect: {
      left: sameLine ? start.left : x,
      top: start.top,
      bottom: end.bottom,
    },
  };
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

function clearOfSuggestions(left, top, width, height) {
  let next = top;
  for (const node of ctx.editor.dom.querySelectorAll(".suggest")) {
    for (const box of node.getClientRects()) {
      const overlaps =
        box.left < left + width &&
        box.right > left &&
        box.top < next + height &&
        box.bottom > next;
      if (overlaps) next = Math.max(next, box.bottom + 8);
    }
  }
  return next;
}

function showPopover(note, rect) {
  clearTimeout(hideTimer);
  const popover = $("popover");
  if (popoverId === note.id && !popover.hidden) return;
  popoverId = note.id;
  fillPopover(note);
  popover.hidden = false;
  const width = popover.offsetWidth;
  const height = popover.offsetHeight;
  const left = Math.max(
    12,
    Math.min(rect.left, window.innerWidth - width - 12),
  );
  const below = clearOfSuggestions(left, rect.bottom + 8, width, height);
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
  if (event.target.closest?.(".suggest")) {
    if (popoverId) scheduleHide();
    return;
  }
  if (frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    if (!$("ask-button").hidden) return;
    const hit = hitTest(clientX, clientY);
    if (hit) showPopover(hit.note, hit.rect);
    else if (popoverId) scheduleHide();
  });
}

function onMouseUp(event) {
  const editor = ctx.editor;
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
  const mode = ctx.ui().mode;
  setMode(["passages", "proof"].includes(mode) ? mode : "draft");
}

export function initPassages(options) {
  ctx = options;
  const { dom, scrollDOM } = ctx.editor;
  scrollDOM.addEventListener("scroll", () => {
    hidePopover();
    hideAsk();
  });
  dom.addEventListener("mousemove", onMouseMove);
  dom.addEventListener("mouseleave", scheduleHide);
  dom.addEventListener("mouseup", onMouseUp);
  dom.addEventListener("keydown", hideAsk);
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
