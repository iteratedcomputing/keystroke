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

function accept(suggestion, text = suggestion.after) {
  const { editor } = ctx;
  const current = editor.value.slice(suggestion.from, suggestion.to);
  if (current === suggestion.before) {
    resolve(suggestion, "accepted");
    editor.replace(
      suggestion.from,
      suggestion.to,
      text,
      suggestion.from + text.length,
      suggestion.from + text.length,
    );
    editor.focus?.();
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

function fit(field) {
  field.style.height = "auto";
  field.style.height = `${field.scrollHeight}px`;
}

function startEditing(node, suggestion) {
  if (node.classList.contains("editing")) return;
  node.classList.add("editing");
  const field = el("textarea", "suggest-edit");
  field.value = suggestion.after;
  field.rows = 1;
  field.spellcheck = true;
  field.setAttribute("aria-label", "edit the suggestion, enter to accept");
  const done = () => accept(suggestion, field.value);
  const cancel = () => {
    node.classList.remove("editing");
    field.remove();
    node.querySelector(".suggest-add")?.removeAttribute("hidden");
    ctx.editor.focus?.();
  };
  field.addEventListener("input", () => fit(field));
  field.addEventListener("keydown", (event) => {
    event.stopPropagation();
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      done();
    } else if (event.key === "Escape") {
      event.preventDefault();
      cancel();
    }
  });
  node.querySelector(".suggest-add")?.setAttribute("hidden", "");
  node.querySelector(".suggest-actions").before(field);
  requestAnimationFrame(() => {
    fit(field);
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  });
  node._accept = done;
}

function build(suggestion) {
  return () => {
    const node = el("span", "suggest");
    if (suggestion.after) {
      const add = el("span", "suggest-add", suggestion.after);
      add.title = "double-click to edit before accepting";
      add.addEventListener("dblclick", (event) => {
        event.preventDefault();
        startEditing(node, suggestion);
      });
      node.append(add);
    }
    const actions = el("span", "suggest-actions");
    actions.title = `suggested by ${shortModel(suggestion.model)}`;
    actions.append(
      button("✓", "accept", () =>
        node._accept ? node._accept() : accept(suggestion),
      ),
      button("✎", "edit before accepting", () =>
        startEditing(node, suggestion),
      ),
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
