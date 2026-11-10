import { editKey, locateEdits, parseEdits } from "./edits.js";
import { shortModel } from "./threads.js";
import { widget } from "./editor.js";

let ctx = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function resolved() {
  const session = ctx.session();
  session.suggestions ??= {};
  return session.suggestions;
}

function threads() {
  const session = ctx.session();
  return [
    ...(session.chat?.tabs ?? []),
    ...(session.notes ?? []),
    ...(session.proof ? [session.proof] : []),
  ];
}

function allEdits() {
  return threads().flatMap((thread) =>
    thread.messages
      .filter((m) => m.role === "assistant" && m.content)
      .flatMap((m) =>
        parseEdits(m.content).map((edit) => ({ ...edit, model: m.model })),
      ),
  );
}

function resolve(suggestion, outcome) {
  resolved()[suggestion.key] = outcome;
  ctx.persist();
}

function accept(suggestion) {
  const { editor } = ctx;
  const current = editor.value.slice(suggestion.from, suggestion.to);
  if (current === suggestion.before) {
    resolve(suggestion, "accepted");
    editor.replace(
      suggestion.from,
      suggestion.to,
      suggestion.after,
      suggestion.from + suggestion.after.length,
      suggestion.from + suggestion.after.length,
    );
  }
  renderSuggestions();
}

function reject(suggestion) {
  resolve(suggestion, "rejected");
  renderSuggestions();
}

function button(label, title, onClick) {
  const node = el("button", "suggest-button", label);
  node.title = title;
  node.addEventListener("mousedown", (event) => event.preventDefault());
  node.addEventListener("click", (event) => {
    event.preventDefault();
    onClick();
  });
  return node;
}

function build(suggestion) {
  return () => {
    const node = el("span", "suggest");
    if (suggestion.after)
      node.append(el("span", "suggest-add", suggestion.after));
    const actions = el("span", "suggest-actions");
    actions.title = `suggested by ${shortModel(suggestion.model)}`;
    actions.append(
      button("✓", "accept", () => accept(suggestion)),
      button("✕", "reject", () => reject(suggestion)),
    );
    node.append(actions);
    return node;
  };
}

export function renderSuggestions() {
  if (!ctx) return;
  const placed = locateEdits(ctx.editor.value, allEdits(), resolved());
  ctx.editor.setMarks(
    "suggestions",
    placed.flatMap((s) => [
      { from: s.from, to: s.to, className: "suggest-del" },
      {
        from: s.to,
        to: s.to,
        widget: widget(`${s.key}:${s.from}`, build(s)),
      },
    ]),
  );
  ctx.onRender?.();
}

export function editStatus(edit) {
  const outcome = resolved()[editKey(edit)];
  if (outcome) return outcome;
  return ctx.editor.value.includes(edit.before) ? "open" : "missing";
}

export function acceptEdit(edit) {
  const from = ctx.editor.value.indexOf(edit.before);
  if (from === -1) return;
  accept({ ...edit, key: editKey(edit), from, to: from + edit.before.length });
}

export function rejectEdit(edit) {
  reject({ ...edit, key: editKey(edit) });
}

export function revealEdit(edit) {
  const from = ctx.editor.value.indexOf(edit.before);
  if (from !== -1) ctx.editor.scrollTo(from);
}

export function initSuggestions(options) {
  ctx = options;
  renderSuggestions();
}
