import { findMatches } from "./editing.js";

const $ = (id) => document.getElementById(id);

let matches = [];
let current = -1;

function isOpen() {
  return !$("find-bar").hidden;
}

function syncBackdrop() {
  const editor = $("editor");
  const backdrop = $("find-backdrop");
  backdrop.style.width = `${editor.clientWidth}px`;
  backdrop.style.height = `${editor.clientHeight}px`;
  backdrop.scrollTop = editor.scrollTop;
}

function render() {
  const text = $("editor").value;
  const fragment = document.createDocumentFragment();
  let at = 0;
  matches.forEach((match, i) => {
    fragment.append(text.slice(at, match.start));
    const mark = document.createElement("mark");
    mark.textContent = text.slice(match.start, match.end);
    if (i === current) mark.className = "current";
    fragment.append(mark);
    at = match.end;
  });
  fragment.append(text.slice(at), "\n ");
  $("find-backdrop").replaceChildren(fragment);
  syncBackdrop();
  const query = $("find-input").value;
  $("find-count").textContent = !query
    ? ""
    : matches.length
      ? `${current + 1} of ${matches.length}`
      : "no matches";
}

function reveal() {
  const match = matches[current];
  if (!match) return;
  const editor = $("editor");
  editor.setSelectionRange(match.start, match.end);
  const mark = $("find-backdrop").querySelector("mark.current");
  if (!mark) return;
  const top = mark.offsetTop;
  if (
    top < editor.scrollTop ||
    top > editor.scrollTop + editor.clientHeight - 60
  ) {
    editor.scrollTop = Math.max(0, top - editor.clientHeight / 3);
  }
  syncBackdrop();
}

function search(from) {
  matches = findMatches($("editor").value, $("find-input").value);
  const next = matches.findIndex((m) => m.start >= from);
  current = matches.length ? Math.max(next, 0) : -1;
  render();
  reveal();
}

export function step(direction) {
  if (!isOpen()) {
    openFind();
    return;
  }
  if (!matches.length) return;
  current = (current + direction + matches.length) % matches.length;
  render();
  reveal();
}

export function openFind() {
  const editor = $("editor");
  const { selectionStart, selectionEnd, value } = editor;
  const selected = value.slice(selectionStart, selectionEnd);
  const input = $("find-input");
  if (selected && !selected.includes("\n")) input.value = selected;
  $("find-bar").hidden = false;
  input.focus();
  input.select();
  search(selectionStart);
}

export function closeFind() {
  if (!isOpen()) return;
  $("find-bar").hidden = true;
  $("find-backdrop").replaceChildren();
  const match = matches[current];
  matches = [];
  current = -1;
  const editor = $("editor");
  editor.focus();
  if (match) editor.setSelectionRange(match.start, match.end);
}

export function findEdited() {
  if (!isOpen()) return;
  matches = findMatches($("editor").value, $("find-input").value);
  current = matches.length
    ? Math.min(Math.max(current, 0), matches.length - 1)
    : -1;
  render();
}

export function initFind() {
  const input = $("find-input");
  input.addEventListener("input", () => {
    const match = matches[current];
    search(match ? match.start : $("editor").selectionStart);
  });
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      step(event.shiftKey ? -1 : 1);
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeFind();
    }
  });
  $("find-next").addEventListener("click", () => step(1));
  $("find-prev").addEventListener("click", () => step(-1));
  $("find-close").addEventListener("click", closeFind);
  const editor = $("editor");
  editor.addEventListener("scroll", () => isOpen() && syncBackdrop());
  editor.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && isOpen()) closeFind();
  });
  new ResizeObserver(() => isOpen() && syncBackdrop()).observe(editor);
}
