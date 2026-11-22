import {
  Compartment,
  Decoration,
  EditorSelection,
  EditorState,
  EditorView,
  HighlightStyle,
  StateEffect,
  StateField,
  defaultKeymap,
  history,
  historyKeymap,
  keymap,
  markdown,
  markdownLanguage,
  placeholder,
  syntaxHighlighting,
  hoverTooltip,
  tags,
  WidgetType,
} from "/vendor/codemirror.js";
import { wrapSelection } from "./editing.js";
import { linkTooltip } from "./links.js";

const RESERVED_KEYS = new Set(
  [
    "Mod-b",
    "Mod-f",
    "Mod-g",
    "Mod-i",
    "Mod-k",
    "Mod-l",
    "Mod-p",
    "Mod-s",
  ].flatMap((key) => [key, `Shift-${key}`]),
);

function normalizeKey(key) {
  if (!key) return key;
  const parts = key.split("-");
  const name = parts.pop().toLowerCase();
  return [...parts.sort(), name].join("-");
}

const UNWANTED_KEYS = [
  "Alt-ArrowUp",
  "Alt-ArrowDown",
  "Shift-Alt-ArrowUp",
  "Shift-Alt-ArrowDown",
];

const JUMP_LINES = 10;

function jump(forward) {
  return (view) => {
    view.dispatch({
      selection: EditorSelection.create(
        view.state.selection.ranges.map((range) => {
          let next = EditorSelection.cursor(range.head, range.assoc);
          for (let i = 0; i < JUMP_LINES; i++) {
            next = view.moveVertically(next, forward);
          }
          return next;
        }),
        view.state.selection.mainIndex,
      ),
      scrollIntoView: true,
      userEvent: "select",
    });
    return true;
  };
}

const RESERVED = new Set(
  [...RESERVED_KEYS, ...UNWANTED_KEYS].map(normalizeKey),
);

function reserved(binding) {
  return [binding.key, binding.mac].some((k) => RESERVED.has(normalizeKey(k)));
}

const setLayer = StateEffect.define();

const layers = StateField.define({
  create: () => ({ ranges: {}, deco: Decoration.none }),
  update(value, tr) {
    let ranges = value.ranges;
    let changed = false;
    for (const effect of tr.effects) {
      if (effect.is(setLayer)) {
        ranges = { ...ranges, [effect.value.layer]: effect.value.marks };
        changed = true;
      }
    }
    if (!changed) {
      return tr.docChanged
        ? { ranges, deco: value.deco.map(tr.changes) }
        : value;
    }
    const length = tr.state.doc.length;
    const marks = Object.values(ranges)
      .flat()
      .map((m) => ({
        ...m,
        from: Math.max(0, m.from),
        to: Math.min(length, m.to),
      }))
      .filter((m) => (m.widget ? m.to >= m.from : m.to > m.from))
      .map((m) =>
        m.widget
          ? Decoration.widget({ widget: m.widget, side: 1 }).range(m.to)
          : Decoration.mark({
              class: m.className,
              attributes: m.attributes,
            }).range(m.from, m.to),
      );
    return { ranges, deco: Decoration.set(marks, true) };
  },
  provide: (field) => EditorView.decorations.from(field, (v) => v.deco),
});

class DomWidget extends WidgetType {
  constructor(key, build) {
    super();
    this.key = key;
    this.build = build;
  }

  eq(other) {
    return other.key === this.key;
  }

  toDOM() {
    return this.build();
  }

  ignoreEvent() {
    return true;
  }
}

export function widget(key, build) {
  return new DomWidget(key, build);
}

const markdownStyle = HighlightStyle.define([
  { tag: tags.heading1, fontSize: "1.45em", fontWeight: "700" },
  { tag: tags.heading2, fontSize: "1.25em", fontWeight: "700" },
  {
    tag: [tags.heading3, tags.heading4, tags.heading5, tags.heading6],
    fontWeight: "700",
  },
  { tag: tags.strong, fontWeight: "700" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strikethrough, textDecoration: "line-through" },
  { tag: tags.link, color: "var(--accent)" },
  { tag: tags.url, color: "var(--dim)" },
  { tag: tags.monospace, color: "#c9a2e8" },
  { tag: tags.quote, color: "var(--dim)", fontStyle: "italic" },
  { tag: [tags.processingInstruction, tags.meta], color: "var(--faint)" },
  { tag: tags.contentSeparator, color: "var(--faint)" },
]);

function wrapOnType(view, from, to, text) {
  const { main } = view.state.selection;
  if (main.empty || view.state.selection.ranges.length > 1) return false;
  const edit = wrapSelection(
    view.state.doc.toString(),
    main.from,
    main.to,
    text,
  );
  if (!edit) return false;
  view.dispatch({
    changes: { from: edit.start, to: edit.end, insert: edit.text },
    selection: EditorSelection.range(edit.selectionStart, edit.selectionEnd),
    userEvent: "input.type",
  });
  return true;
}

function insertSpaces(view) {
  view.dispatch(view.state.replaceSelection("  "), {
    scrollIntoView: true,
    userEvent: "input",
  });
  return true;
}

export function createEditor(parent, { keys = [] } = {}) {
  const listeners = [];
  const editable = new Compartment();
  const hint = new Compartment();
  let silent = false;
  let disabled = false;

  function extensions(placeholderText) {
    return [
      history(),
      layers,
      markdown({ base: markdownLanguage }),
      syntaxHighlighting(markdownStyle),
      EditorView.lineWrapping,
      EditorView.inputHandler.of(wrapOnType),
      hoverTooltip(linkTooltip, { hoverTime: 350 }),
      keymap.of([
        ...keys,
        { key: "Tab", run: insertSpaces },
        { key: "Alt-ArrowUp", run: jump(false) },
        { key: "Alt-ArrowDown", run: jump(true) },
        ...historyKeymap,
        ...defaultKeymap.filter((b) => !reserved(b)),
      ]),
      editable.of([
        EditorView.editable.of(!disabled),
        EditorState.readOnly.of(disabled),
      ]),
      hint.of(placeholder(placeholderText)),
      EditorView.contentAttributes.of({ spellcheck: "true" }),
      EditorView.updateListener.of((update) => {
        if (update.docChanged && !silent) {
          queueMicrotask(() => listeners.forEach((fn) => fn()));
        }
      }),
    ];
  }

  const view = new EditorView({
    parent,
    state: EditorState.create({ doc: "", extensions: extensions("") }),
  });
  let placeholderText = "";

  return {
    view,
    dom: view.dom,
    scrollDOM: view.scrollDOM,
    get value() {
      return view.state.doc.toString();
    },
    set value(text) {
      if (text === view.state.doc.toString()) return;
      const marks = view.state.field(layers).ranges;
      silent = true;
      view.setState(
        EditorState.create({
          doc: text,
          extensions: extensions(placeholderText),
        }),
      );
      silent = false;
      for (const [layer, list] of Object.entries(marks)) {
        view.dispatch({ effects: setLayer.of({ layer, marks: list }) });
      }
    },
    get selectionStart() {
      return view.state.selection.main.from;
    },
    get selectionEnd() {
      return view.state.selection.main.to;
    },
    setSelectionRange(start, end = start) {
      view.dispatch({ selection: EditorSelection.range(start, end) });
    },
    get disabled() {
      return disabled;
    },
    set disabled(value) {
      disabled = Boolean(value);
      view.dom.classList.toggle("disabled", disabled);
      view.dispatch({
        effects: editable.reconfigure([
          EditorView.editable.of(!disabled),
          EditorState.readOnly.of(disabled),
        ]),
      });
    },
    set placeholder(text) {
      placeholderText = text;
      view.dispatch({ effects: hint.reconfigure(placeholder(text)) });
    },
    focus() {
      view.focus();
    },
    get focused() {
      return view.hasFocus;
    },
    replace(from, to, text, selectionStart, selectionEnd) {
      view.dispatch({
        changes: { from, to, insert: text },
        selection: EditorSelection.range(selectionStart, selectionEnd),
        scrollIntoView: true,
        userEvent: "input",
      });
    },
    setMarks(layer, marks) {
      view.dispatch({ effects: setLayer.of({ layer, marks }) });
    },
    scrollTo(pos) {
      view.dispatch({
        effects: EditorView.scrollIntoView(pos, { y: "nearest", yMargin: 80 }),
      });
    },
    coordsAt(pos) {
      return view.coordsAtPos(pos);
    },
    posAt(x, y) {
      return view.posAtCoords({ x, y }, false);
    },
    onInput(fn) {
      listeners.push(fn);
    },
  };
}
