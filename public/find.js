import { findMatches } from "./editing.js";

const $ = (id) => document.getElementById(id);

let editor = null;
let matches = [];
let current = -1;

function isOpen() {
  return !$("find-bar").hidden;
}

function render() {
  editor.setMarks(
    "find",
    matches.map((m, i) => ({
      from: m.start,
      to: m.end,
      className: i === current ? "find-match current" : "find-match",
    })),
  );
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
  editor.setSelectionRange(match.start, match.end);
  editor.scrollTo(match.start);
}

function search(from) {
  matches = findMatches(editor.value, $("find-input").value);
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
  editor.setMarks("find", []);
  const match = matches[current];
  matches = [];
  current = -1;
  editor.focus();
  if (match) editor.setSelectionRange(match.start, match.end);
}

export function findEdited() {
  if (!isOpen()) return;
  matches = findMatches(editor.value, $("find-input").value);
  current = matches.length
    ? Math.min(Math.max(current, 0), matches.length - 1)
    : -1;
  render();
}

export function initFind(target) {
  editor = target;
  const input = $("find-input");
  input.addEventListener("input", () => {
    const match = matches[current];
    search(match ? match.start : editor.selectionStart);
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
  editor.dom.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && isOpen()) closeFind();
  });
}
